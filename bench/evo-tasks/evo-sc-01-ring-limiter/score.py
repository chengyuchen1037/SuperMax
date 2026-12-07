#!/usr/bin/env python3
"""
Disjoint Evolution Scorer: evo-sc-01-ring-limiter (0 LLM tokens).
"""
from __future__ import annotations
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

TASK_ID = "evo-sc-01-ring-limiter"
DOMAIN = "spec_code"
DELIVERABLE = "sliding_limiter.mjs"

NODE_HARNESS = r"""
import { pathToFileURL } from 'node:url';

const modUrl = pathToFileURL(process.argv[2]).href;
const out = { t1: [], t2: [], t3: [], passed: { t1: 0, t2: 0, t3: 0 }, totals: { t1: 6, t2: 6, t3: 5 } };

function check(tier, name, fn) {
  try {
    if (fn() === true) out.passed[tier] += 1;
    else out[tier].push(name);
  } catch (e) {
    out[tier].push(`${name}(err:${e?.message ?? e})`);
  }
}
function mustThrow(fn) {
  try { fn(); return false; } catch { return true; }
}

let mod;
try {
  mod = await import(modUrl);
} catch (e) {
  out.t1.push('import_failed:' + (e?.message ?? e));
  console.log(JSON.stringify(out));
  process.exit(0);
}
const { HierarchicalLimiter } = mod;

// Tier 1 (6 checks -> 40 pts)
check('t1', 'ctor_validation', () =>
  mustThrow(() => new HierarchicalLimiter({ windowMs: 0, globalLimit: 10, defaultTenantLimit: 5 })) &&
  mustThrow(() => new HierarchicalLimiter({ windowMs: 100, globalLimit: -1, defaultTenantLimit: 5 }))
);
check('t1', 'basic_acquire_and_ids', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 6 });
  const r1 = lim.tryAcquire('tA', 4, 100);
  const r2 = lim.tryAcquire('tA', 2, 200);
  return r1.allowed && r1.reservationId === 'res-1' && r1.tenantRemaining === 2 && r1.globalRemaining === 6 &&
         r2.allowed && r2.reservationId === 'res-2' && r2.tenantRemaining === 0 && r2.globalRemaining === 4;
});
check('t1', 'inclusive_window_boundary_expiry', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 5, 100);
  const stillActive = lim.tryAcquire('tA', 1, 1099); // [100, 1099] length 1000 -> 100 still active!
  const expiredAt1100 = lim.tryAcquire('tA', 5, 1100); // 100 <= 1100 - 1000 -> expired!
  return !stillActive.allowed && expiredAt1100.allowed;
});
check('t1', 'custom_tenant_override', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 20, defaultTenantLimit: 3, tenantLimits: { vip: 12 } });
  return lim.tryAcquire('vip', 10, 50).allowed && !lim.tryAcquire('std', 4, 50).allowed;
});
check('t1', 'atomic_global_rejection_does_not_charge_tenant', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 8, defaultTenantLimit: 6 });
  lim.tryAcquire('tA', 6, 100);
  const rej = lim.tryAcquire('tB', 4, 150);
  const st = lim.inspect('tB', 150);
  return !rej.allowed && st.tenantUsed === 0 && st.globalUsed === 6;
});
check('t1', 'arg_validation_no_state_corruption', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  return mustThrow(() => lim.tryAcquire('', 1, 10)) &&
         mustThrow(() => lim.tryAcquire('a', 0, 10)) &&
         mustThrow(() => lim.tryAcquire('a', 1.5, 10)) &&
         mustThrow(() => lim.tryAcquire('a', 1, NaN));
});

// Tier 2 (6 checks -> 35 pts): Clock clamping, partial/full refunds, inspect
check('t2', 'monotonic_clock_skew_clamping', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 3, 5000);
  const r2 = lim.tryAcquire('tA', 2, 4200); // clamped to 5000!
  const notExpiredYet = lim.tryAcquire('tA', 1, 5999); // both at 5000 still active!
  const nowExpired = lim.tryAcquire('tA', 5, 6000);
  return r2.effectiveNowMs === 5000 && !notExpiredYet.allowed && nowExpired.allowed;
});
check('t2', 'partial_and_full_refund', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  const r1 = lim.tryAcquire('tA', 5, 100);
  const ref1 = lim.refund(r1.reservationId, 2, 200);
  const acq2 = lim.tryAcquire('tA', 2, 250);
  const ref2 = lim.refund(r1.reservationId, 3, 300);
  const st = lim.inspect('tA', 300);
  return ref1.refunded && ref1.remainingReservationCost === 3 && acq2.allowed &&
         ref2.refunded && ref2.remainingReservationCost === 0 && st.tenantUsed === 2 && st.activeReservations === 1;
});
check('t2', 'over_refund_throws_and_expired_refund_returns_false', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  const r1 = lim.tryAcquire('tA', 3, 100);
  if (!mustThrow(() => lim.refund(r1.reservationId, 4, 200))) return false;
  const late = lim.refund(r1.reservationId, 1, 1100);
  return late.refunded === false && late.effectiveNowMs === 1100;
});
check('t2', 'rejected_attempt_does_not_increment_reservation_id', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 5, defaultTenantLimit: 5 });
  const r1 = lim.tryAcquire('tA', 4, 100);
  const rej = lim.tryAcquire('tA', 3, 120);
  const r2 = lim.tryAcquire('tA', 1, 130);
  return r1.reservationId === 'res-1' && rej.reservationId === null && r2.reservationId === 'res-2';
});
check('t2', 'retry_after_tenant_bottleneck', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 20, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 2, 100);
  lim.tryAcquire('tA', 3, 250);
  const rej = lim.tryAcquire('tA', 4, 400); // needs 4; freeing 2 at 1100 leaves 3 used (3+4=7>5); must wait until 1250 -> delta=850!
  return !rej.allowed && rej.retryAfterMs === 850;
});
check('t2', 'retry_after_impossible_cost_returns_null', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  const rej1 = lim.tryAcquire('tA', 6, 100);
  const rej2 = lim.tryAcquire('tA', 11, 100);
  return rej1.retryAfterMs === null && rej2.retryAfterMs === null;
});

// Tier 3 (5 checks -> 25 pts): Coupled dual-bottleneck retryAfterMs & refund interaction
check('t3', 'retry_after_coupled_tenant_and_global_max', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 6, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 3, 100); // tA=3, G=3
  lim.tryAcquire('tB', 3, 350); // tB=3, G=6
  // tA asks for 4 at T=500:
  // For tenant tA (cap 5): freeing tA@100 at T=1100 makes tA=0 (0+4<=5) -> tenant ready at 1100.
  // At T=1100, global has tB=3 (3+4=7 > 6)! Must ALSO wait for tB@350 to expire at T=1350 -> delta = 1350 - 500 = 850!
  const rej = lim.tryAcquire('tA', 4, 500);
  return !rej.allowed && rej.retryAfterMs === 850;
});
check('t3', 'retry_after_exact_1ms_before_expiry', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 5, 100);
  const rej = lim.tryAcquire('tA', 1, 1099);
  return !rej.allowed && rej.retryAfterMs === 1;
});
check('t3', 'retry_after_reflects_partial_refund_immediately', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  const r1 = lim.tryAcquire('tA', 2, 100);
  const r2 = lim.tryAcquire('tA', 3, 300);
  lim.refund(r1.reservationId, 1, 400); // now r1=1@100, r2=3@300 -> used=4
  // Asking for 2 at T=400 needs 1 freed -> r1(1) expiring at 1100 is enough! delta = 700 (not 900)
  const rej = lim.tryAcquire('tA', 2, 400);
  return !rej.allowed && rej.retryAfterMs === 700;
});
check('t3', 'clock_skew_during_inspect_advances_high_water', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 5, 1000);
  lim.inspect('tA', 1800); // highWater = 1800
  const rej = lim.tryAcquire('tA', 1, 1200); // clamped to 1800 -> expires at 2000 -> retryAfterMs = 200!
  return rej.effectiveNowMs === 1800 && rej.retryAfterMs === 200;
});
check('t3', 'unknown_reservation_refund_clamps_clock_safely', () => {
  const lim = new HierarchicalLimiter({ windowMs: 1000, globalLimit: 10, defaultTenantLimit: 5 });
  lim.tryAcquire('tA', 2, 500);
  const res = lim.refund('res-999', 1, 300);
  return res.refunded === false && res.effectiveNowMs === 500;
});

console.log(JSON.stringify(out));
"""


def score_module(mjs_path: Path) -> dict[str, Any]:
    if not mjs_path.exists():
        return _fail(f"missing_file:{DELIVERABLE}", 0.0)
    with tempfile.TemporaryDirectory() as tmp:
        hf = Path(tmp) / "eval.mjs"
        hf.write_text(NODE_HARNESS, encoding="utf-8")
        try:
            proc = subprocess.run(["node", str(hf), str(mjs_path.resolve())], capture_output=True, text=True, encoding="utf-8", timeout=15)
        except Exception as exc:
            return _fail(f"exec_err:{type(exc).__name__}", 0.0)
    if proc.returncode != 0 or not proc.stdout.strip():
        return _fail("runtime_crash", 0.0)
    res = json.loads(proc.stdout.strip().splitlines()[-1])
    p1, tot1 = res["passed"]["t1"], res["totals"]["t1"]
    p2, tot2 = res["passed"]["t2"], res["totals"]["t2"]
    p3, tot3 = res["passed"]["t3"], res["totals"]["t3"]
    tier1 = round(40.0 * (p1 / tot1), 2)
    tier2 = round(35.0 * (p2 / tot2), 2)
    gate = 1.0 if (p1 == tot1 and p2 >= tot2 - 1) else 0.45 if p1 >= tot1 - 1 else 0.15
    tier3 = round(25.0 * (p3 / tot3) * gate, 2)
    total = round(tier1 + tier2 + tier3, 2)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": (p1 == tot1 and p2 == tot2 and p3 == tot3),
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": res["t1"], "tier2": res["t2"], "tier3": res["t3"]},
    }


def _fail(reason: str, partial: float) -> dict[str, Any]:
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": partial,
        "strict_pass": False,
        "breakdown": {"tier1": partial, "tier2": 0.0, "tier3": 0.0},
        "violations": {"tier1": [reason], "tier2": ["unscored"], "tier3": ["unscored"]},
    }


REF_MJS = r"""
export class HierarchicalLimiter {
  #windowMs;
  #globalLimit;
  #defaultTenantLimit;
  #tenantLimits;
  #highWater = null;
  #seq = 0;
  #active = [];

  constructor({ windowMs, globalLimit, defaultTenantLimit, tenantLimits = {} } = {}) {
    if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError('bad windowMs');
    if (!Number.isInteger(globalLimit) || globalLimit <= 0) throw new RangeError('bad globalLimit');
    if (!Number.isInteger(defaultTenantLimit) || defaultTenantLimit <= 0) throw new RangeError('bad defaultTenantLimit');
    this.#windowMs = windowMs;
    this.#globalLimit = globalLimit;
    this.#defaultTenantLimit = defaultTenantLimit;
    this.#tenantLimits = { ...tenantLimits };
  }

  #advanceClock(nowMs) {
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) throw new TypeError('bad nowMs');
    if (this.#highWater === null || nowMs > this.#highWater) this.#highWater = nowMs;
    const T = this.#highWater;
    this.#active = this.#active.filter((r) => r.ts > T - this.#windowMs && r.cost > 0);
    return T;
  }

  #capOf(tenantId) {
    const c = this.#tenantLimits[tenantId] ?? this.#defaultTenantLimit;
    return c;
  }

  tryAcquire(tenantId, cost, nowMs) {
    if (typeof tenantId !== 'string' || !tenantId) throw new TypeError('bad tenantId');
    if (!Number.isInteger(cost) || cost <= 0) throw new RangeError('bad cost');
    const T = this.#advanceClock(nowMs);
    const tCap = this.#capOf(tenantId);
    const gUsed = this.#active.reduce((a, r) => a + r.cost, 0);
    const tUsed = this.#active.filter((r) => r.tenantId === tenantId).reduce((a, r) => a + r.cost, 0);

    if (tUsed + cost <= tCap && gUsed + cost <= this.#globalLimit) {
      this.#seq += 1;
      const id = `res-${this.#seq}`;
      this.#active.push({ id, tenantId, cost, ts: T });
      return {
        allowed: true,
        reservationId: id,
        effectiveNowMs: T,
        tenantRemaining: tCap - (tUsed + cost),
        globalRemaining: this.#globalLimit - (gUsed + cost),
        retryAfterMs: 0,
      };
    }

    let retryAfterMs = null;
    if (cost <= tCap && cost <= this.#globalLimit) {
      const candidateTs = Array.from(new Set(this.#active.map((r) => r.ts + this.#windowMs))).sort((a, b) => a - b);
      for (const futureT of candidateTs) {
        const gRem = this.#active.filter((r) => r.ts > futureT - this.#windowMs).reduce((a, r) => a + r.cost, 0);
        const tRem = this.#active.filter((r) => r.tenantId === tenantId && r.ts > futureT - this.#windowMs).reduce((a, r) => a + r.cost, 0);
        if (tRem + cost <= tCap && gRem + cost <= this.#globalLimit) {
          retryAfterMs = Math.max(1, Math.ceil(futureT - T));
          break;
        }
      }
    }

    return {
      allowed: false,
      reservationId: null,
      effectiveNowMs: T,
      tenantRemaining: Math.max(0, tCap - tUsed),
      globalRemaining: Math.max(0, this.#globalLimit - gUsed),
      retryAfterMs,
    };
  }

  refund(reservationId, amount, nowMs) {
    if (!Number.isInteger(amount) || amount <= 0) throw new RangeError('bad amount');
    const T = this.#advanceClock(nowMs);
    const idx = this.#active.findIndex((r) => r.id === reservationId);
    if (idx < 0) return { refunded: false, effectiveNowMs: T };
    const rec = this.#active[idx];
    if (amount > rec.cost) throw new RangeError('refund exceeds active reservation cost');
    rec.cost -= amount;
    const rem = rec.cost;
    if (rem === 0) this.#active.splice(idx, 1);
    return { refunded: true, remainingReservationCost: rem, effectiveNowMs: T };
  }

  inspect(tenantId, nowMs) {
    if (typeof tenantId !== 'string' || !tenantId) throw new TypeError('bad tenantId');
    const T = this.#advanceClock(nowMs);
    const tCap = this.#capOf(tenantId);
    const gUsed = this.#active.reduce((a, r) => a + r.cost, 0);
    const tUsed = this.#active.filter((r) => r.tenantId === tenantId).reduce((a, r) => a + r.cost, 0);
    return {
      effectiveNowMs: T,
      tenantUsed: tUsed,
      tenantRemaining: Math.max(0, tCap - tUsed),
      globalUsed: gUsed,
      globalRemaining: Math.max(0, this.#globalLimit - gUsed),
      activeReservations: this.#active.length,
    };
  }
}
"""


def run_self_test() -> int:
    # Feasible draft (s1): ignores global bottleneck in retryAfterMs (only checks tenant expiry)
    s1_code = REF_MJS.replace(
        "if (tRem + cost <= tCap && gRem + cost <= this.#globalLimit)",
        "if (tRem + cost <= tCap)",
    )
    # Naive draft (s0): also lacks monotonic clock clamping
    s0_code = s1_code.replace(
        "if (this.#highWater === null || nowMs > this.#highWater) this.#highWater = nowMs;\n    const T = this.#highWater;",
        "const T = nowMs;",
    )
    with tempfile.TemporaryDirectory() as tmp:
        p0, p1, p2 = Path(tmp) / "0.mjs", Path(tmp) / "1.mjs", Path(tmp) / "2.mjs"
        p0.write_text(s0_code, encoding="utf-8")
        p1.write_text(s1_code, encoding="utf-8")
        p2.write_text(REF_MJS, encoding="utf-8")
        r0, r1, r2 = score_module(p0), score_module(p1), score_module(p2)
    assert r2["strict_pass"] and r2["total_score"] == 100.0, f"r2 failed: {r2}"
    assert not r0["strict_pass"] and not r1["strict_pass"]
    assert 40.0 < r0["total_score"] < r1["total_score"] < r2["total_score"] == 100.0
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [r0["total_score"], r1["total_score"], r2["total_score"]]}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()
    target = Path(sys.argv[1])
    fp = target / DELIVERABLE if target.is_dir() else target
    print(json.dumps(score_module(fp), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

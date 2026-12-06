#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: sc-01-cron-window
0 LLM tokens. Executes 24 hidden unit, calendar, DST gap/fold, and performance assertions
against `./cron_matcher.mjs` using Node.js in a clean temporary harness.
"""
from __future__ import annotations
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

TASK_ID = "sc-01-cron-window"
DOMAIN = "spec_code"
DELIVERABLE = "cron_matcher.mjs"

NODE_HARNESS = r"""
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const modUrl = pathToFileURL(process.argv[2]).href;
const out = { t1: [], t2: [], t3: [], passed: { t1: 0, t2: 0, t3: 0 }, totals: { t1: 9, t2: 8, t3: 7 }, elapsedSparseMs: null };

function isoMs(s) {
  const t = Date.parse(s);
  if (!Number.isFinite(t)) throw new Error('Invalid ISO returned: ' + s);
  return t;
}
function eqTimes(got, exp) {
  if (!Array.isArray(got) || got.length !== exp.length) return false;
  return got.every((g, i) => typeof g === 'string' && isoMs(g) === isoMs(exp[i]));
}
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
const { parseCron, nextOccurrences } = mod;

// ---- Tier 1 (9 checks -> 40 pts): Basic grammar, steps, wrap-around, aliases, validation ----
check('t1', 'basic_every_15m', () =>
  eqTimes(nextOccurrences('*/15 * * * *', '2026-05-01T10:00:00Z', 3), [
    '2026-05-01T10:15:00.000Z', '2026-05-01T10:30:00.000Z', '2026-05-01T10:45:00.000Z'
  ])
);
check('t1', 'strictly_after_start_with_seconds', () =>
  eqTimes(nextOccurrences('0 * * * *', '2026-05-01T10:00:00Z', 2), [
    '2026-05-01T11:00:00.000Z', '2026-05-01T12:00:00.000Z'
  ]) && eqTimes(nextOccurrences('1 * * * *', '2026-05-01T10:00:30Z', 1), ['2026-05-01T10:01:00.000Z'])
);
check('t1', 'wrap_around_hours_22_to_2', () =>
  eqTimes(nextOccurrences('0 22-2/2 * * *', '2026-05-01T21:00:00Z', 3), [
    '2026-05-01T22:00:00.000Z', '2026-05-02T00:00:00.000Z', '2026-05-02T02:00:00.000Z'
  ])
);
check('t1', 'month_and_dow_aliases', () =>
  eqTimes(nextOccurrences('30 8 * JAN,MAR MON', '2026-01-04T00:00:00Z', 2), [
    '2026-01-05T08:30:00.000Z', '2026-01-12T08:30:00.000Z'
  ])
);
check('t1', 'sunday_0_and_7_and_wrap_dow', () =>
  eqTimes(nextOccurrences('0 9 * * 7', '2026-05-02T00:00:00Z', 1), ['2026-05-03T09:00:00.000Z']) &&
  eqTimes(nextOccurrences('0 9 * * FRI-MON', '2026-05-01T00:00:00Z', 4), [
    '2026-05-01T09:00:00.000Z', '2026-05-02T09:00:00.000Z', '2026-05-03T09:00:00.000Z', '2026-05-04T09:00:00.000Z'
  ])
);
check('t1', 'zero_count_returns_empty', () => {
  const r = nextOccurrences('* * * * *', '2026-05-01T00:00:00Z', 0);
  return Array.isArray(r) && r.length === 0;
});
check('t1', 'reject_wrong_field_count', () => mustThrow(() => parseCron('* * * *')) && mustThrow(() => parseCron('* * * * * *')));
check('t1', 'reject_out_of_bounds_values', () =>
  mustThrow(() => parseCron('60 * * * *')) &&
  mustThrow(() => parseCron('0 24 * * *')) &&
  mustThrow(() => parseCron('0 0 32 * *')) &&
  mustThrow(() => parseCron('0 0 1 13 *')) &&
  mustThrow(() => parseCron('0 0 1 1 8'))
);
check('t1', 'reject_bad_steps_and_modifiers', () =>
  mustThrow(() => parseCron('*/0 * * * *')) &&
  mustThrow(() => parseCron('0 L * * *')) &&
  mustThrow(() => parseCron('0 0 * * 1#6')) &&
  mustThrow(() => parseCron('0 0 * * 1#0'))
);

// ---- Tier 2 (8 checks -> 35 pts): POSIX dom/dow union vs wildcard, L, dL, d#n, Gregorian 2100 ----
check('t2', 'posix_dom_dow_or_union', () =>
  // May 2026: May 13 is Wed, May 15 is Fri (dow=5). Both dom=13 and dow=5 restricted -> OR!
  eqTimes(nextOccurrences('0 12 13 5 5', '2026-05-01T00:00:00Z', 3), [
    '2026-05-01T12:00:00.000Z', '2026-05-08T12:00:00.000Z', '2026-05-13T12:00:00.000Z'
  ])
);
check('t2', 'step_star_is_restricted_not_wildcard', () =>
  // dom="*/10" (1,11,21,31) is NOT literal "*", dow="1" (Monday). Must be OR in May 2026:
  // May 1 (dom=1), May 4 (Mon), May 11 (both Mon & dom=11)
  eqTimes(nextOccurrences('0 6 */10 5 1', '2026-04-30T23:00:00Z', 3), [
    '2026-05-01T06:00:00.000Z', '2026-05-04T06:00:00.000Z', '2026-05-11T06:00:00.000Z'
  ])
);
check('t2', 'dom_L_regular_and_leap', () =>
  eqTimes(nextOccurrences('0 0 L 2 *', '2027-01-01T00:00:00Z', 2), [
    '2027-02-28T00:00:00.000Z', '2028-02-29T00:00:00.000Z'
  ])
);
check('t2', 'dom_L_century_2100_not_leap_2000_is_leap', () =>
  eqTimes(nextOccurrences('0 0 L 2 *', '2099-03-01T00:00:00Z', 1), ['2100-02-28T00:00:00.000Z']) &&
  eqTimes(nextOccurrences('0 0 L 2 *', '2000-01-01T00:00:00Z', 1), ['2000-02-29T00:00:00.000Z'])
);
check('t2', 'dow_last_friday_5L', () =>
  // May 2026 ends Sun May 31 -> last Friday is May 29; June 2026 ends Tue Jun 30 -> last Friday is Jun 26
  eqTimes(nextOccurrences('15 17 * * 5L', '2026-05-01T00:00:00Z', 2), [
    '2026-05-29T17:15:00.000Z', '2026-06-26T17:15:00.000Z'
  ])
);
check('t2', 'dow_nth_weekday_MON_hash_3', () =>
  // May 2026: Mondays are 4, 11, 18, 25 -> 3rd Monday is May 18
  eqTimes(nextOccurrences('0 10 * * MON#3', '2026-05-01T00:00:00Z', 2), [
    '2026-05-18T10:00:00.000Z', '2026-06-15T10:00:00.000Z'
  ])
);
check('t2', 'dow_5th_weekday_skips_4_occurrence_months', () =>
  // Feb 2026 has 4 Mondays; March 2026 starts Sun Mar 1 -> Mondays 2,9,16,23,30 (5th Monday = Mar 30!)
  eqTimes(nextOccurrences('0 8 * * 1#5', '2026-02-01T00:00:00Z', 1), ['2026-03-30T08:00:00.000Z'])
);
check('t2', 'dom_list_combining_number_and_L', () =>
  eqTimes(nextOccurrences('0 0 15,L 4 *', '2026-04-01T00:00:00Z', 2), [
    '2026-04-15T00:00:00.000Z', '2026-04-30T00:00:00.000Z'
  ])
);

// ---- Tier 3 (7 checks -> 25 pts): DST spring-forward skip/shift, fall-back deduplication, sparse fast jump ----
// US Eastern-like 2026 rule: UTC-5 (-300) -> UTC-4 (-240) at 2026-03-08T07:00:00Z (02:00 local jumps to 03:00 local)
// Fall-back: UTC-4 (-240) -> UTC-5 (-300) at 2026-11-01T06:00:00Z (02:00 EDT jumps back to 01:00 EST)
const tzRule = {
  baseOffsetMinutes: -300,
  dstOffsetMinutes: -240,
  dstStartUtc: '2026-03-08T07:00:00.000Z',
  dstEndUtc: '2026-11-01T06:00:00.000Z',
};

check('t3', 'dst_spring_forward_skip_policy', () =>
  // 02:30 local does not exist on 2026-03-08; skip to 2026-03-09 02:30 EDT (= 06:30 UTC)
  eqTimes(nextOccurrences('30 2 * * *', '2026-03-08T05:00:00Z', 2, { tzRule, gapPolicy: 'skip' }), [
    '2026-03-09T06:30:00.000Z', '2026-03-10T06:30:00.000Z'
  ])
);
check('t3', 'dst_spring_forward_shift_single', () =>
  // 02:30 local shifts forward to dstStartUtc = 2026-03-08T07:00:00.000Z
  eqTimes(nextOccurrences('30 2 * * *', '2026-03-08T05:00:00Z', 2, { tzRule, gapPolicy: 'shift_forward' }), [
    '2026-03-08T07:00:00.000Z', '2026-03-09T06:30:00.000Z'
  ])
);
check('t3', 'dst_spring_forward_shift_dedup_multiple_gap_hits', () =>
  // Every 20 min at hour 2..3 (`*/20 2-3 * * *`) hits 02:00, 02:20, 02:40 in gap AND 03:00 right at jump!
  // Must emit 07:00:00Z ONCE, followed by 07:20:00Z (03:20 EDT) and 07:40:00Z (03:40 EDT)!
  eqTimes(nextOccurrences('*/20 2-3 * * *', '2026-03-08T06:50:00Z', 3, { tzRule, gapPolicy: 'shift_forward' }), [
    '2026-03-08T07:00:00.000Z', '2026-03-08T07:20:00.000Z', '2026-03-08T07:40:00.000Z'
  ])
);
check('t3', 'dst_fall_back_first_fold_only', () =>
  // 01:30 local on 2026-11-01 happens at 05:30 UTC (EDT, first fold) and 06:30 UTC (EST, second fold).
  // Must fire ONLY at 05:30 UTC, then next day 2026-11-02 01:30 EST (= 06:30 UTC)!
  eqTimes(nextOccurrences('30 1 * * *', '2026-11-01T04:00:00Z', 2, { tzRule }), [
    '2026-11-01T05:30:00.000Z', '2026-11-02T06:30:00.000Z'
  ])
);
check('t3', 'dst_fall_back_started_after_first_fold_suppresses_repeat', () =>
  // Starting at 05:45 UTC (after first 01:30 EDT at 05:30 UTC, before second 01:30 EST at 06:30 UTC):
  // Second fold at 06:30 UTC must NOT fire; next is 2026-11-02T06:30:00.000Z!
  eqTimes(nextOccurrences('30 1 * * *', '2026-11-01T05:45:00Z', 1, { tzRule }), [
    '2026-11-02T06:30:00.000Z'
  ])
);
check('t3', 'sparse_century_leap_feb29_accuracy_and_speed', () => {
  const t0 = performance.now();
  const res = nextOccurrences('0 0 29 2 *', '2097-03-01T00:00:00Z', 2);
  const dt = performance.now() - t0;
  out.elapsedSparseMs = Math.round(dt * 100) / 100;
  return dt < 200 && eqTimes(res, ['2104-02-29T00:00:00.000Z', '2108-02-29T00:00:00.000Z']);
});
check('t3', 'sparse_friday_13th_with_tz_offset', () =>
  // With fixed +540 min (UTC+9), 2026-02-13 00:00 JST = 2026-02-12T15:00:00.000Z ( note: dom=13 AND dow=5? Wait: both restricted -> OR!
  // Let's test dom=29 Feb in UTC+9: 2028-02-29 00:30 JST = 2028-02-28T15:30:00.000Z )
  eqTimes(nextOccurrences('30 0 29 2 *', '2027-01-01T00:00:00Z', 1, { tzRule: { baseOffsetMinutes: 540 } }), [
    '2028-02-28T15:30:00.000Z'
  ])
);

console.log(JSON.stringify(out));
"""


def score_module(mjs_path: Path) -> dict[str, Any]:
    if not mjs_path.exists():
        return _fail(f"missing_file:{DELIVERABLE}")

    with tempfile.TemporaryDirectory() as tmp:
        harness_path = Path(tmp) / "run_harness.mjs"
        harness_path.write_text(NODE_HARNESS, encoding="utf-8")
        try:
            proc = subprocess.run(
                ["node", str(harness_path), str(mjs_path.resolve())],
                capture_output=True,
                text=True,
                timeout=8,
                encoding="utf-8",
            )
        except subprocess.TimeoutExpired:
            return _fail("execution_timeout_exceeded_8s")

    if proc.returncode != 0 or not proc.stdout.strip():
        err_snip = (proc.stderr or proc.stdout or "unknown_error").strip().splitlines()[-1][:160]
        return _fail(f"runtime_crash:{err_snip}")

    try:
        res = json.loads(proc.stdout.strip().splitlines()[-1])
    except Exception:
        return _fail("malformed_harness_json")

    tier1 = round(40.0 * (res["passed"]["t1"] / res["totals"]["t1"]), 2)
    tier2 = round(35.0 * (res["passed"]["t2"] / res["totals"]["t2"]), 2)
    tier3 = round(25.0 * (res["passed"]["t3"] / res["totals"]["t3"]), 2)
    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (len(res["t1"]) == 0 and len(res["t2"]) == 0 and len(res["t3"]) == 0)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": res["t1"], "tier2": res["t2"], "tier3": res["t3"]},
        "metrics": {"passed_counts": res["passed"], "elapsed_sparse_ms": res.get("elapsedSparseMs")},
    }


def _fail(reason: str) -> dict[str, Any]:
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": 0.0,
        "strict_pass": False,
        "breakdown": {"tier1": 0.0, "tier2": 0.0, "tier3": 0.0},
        "violations": {"tier1": [reason], "tier2": ["unscored"], "tier3": ["unscored"]},
        "metrics": {},
    }


REFERENCE_SOLUTION = r"""
const MONTHS = { JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,OCT:10,NOV:11,DEC:12 };
const DOWS = { SUN:0,MON:1,TUE:2,WED:3,THU:4,FRI:5,SAT:6 };

function isLeap(y) { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }
function daysInMonth(y, m) {
  return [0, 31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m];
}

function parseAtom(tok, min, max, aliases, isDow) {
  const up = tok.toUpperCase();
  if (aliases && up in aliases) return aliases[up];
  if (!/^\d+$/.test(up)) throw new Error('Invalid number: ' + tok);
  const v = Number(up);
  if (isDow && v === 7) return 7;
  if (v < min || v > max) throw new Error('Out of bounds: ' + tok);
  return v;
}

function parseField(raw, min, max, aliases, kind) {
  if (!raw) throw new Error('Empty field');
  const isWildcard = raw === '*';
  const values = new Set();
  let hasL = false;
  const dowL = new Set();
  const dowNth = [];

  for (const part of raw.split(',')) {
    if (!part) throw new Error('Empty list element');
    if (kind === 'dom' && part.toUpperCase() === 'L') { hasL = true; continue; }
    if (kind === 'dow' && /^([A-Za-z0-9]+)L$/i.test(part)) {
      const m = part.match(/^([A-Za-z0-9]+)L$/i);
      const d = parseAtom(m[1], 0, 7, DOWS, true) % 7;
      dowL.add(d);
      continue;
    }
    if (kind === 'dow' && /^([A-Za-z0-9]+)#(\d+)$/.test(part)) {
      const m = part.match(/^([A-Za-z0-9]+)#(\d+)$/);
      const d = parseAtom(m[1], 0, 7, DOWS, true) % 7;
      const n = Number(m[2]);
      if (n < 1 || n > 5) throw new Error('Invalid #n');
      dowNth.push([d, n]);
      continue;
    }
    if (/[L#]/i.test(part)) throw new Error('Unsupported modifier in ' + kind);

    const slash = part.split('/');
    if (slash.length > 2) throw new Error('Malformed step');
    const step = slash.length === 2 ? (/^\d+$/.test(slash[1]) ? Number(slash[1]) : -1) : 1;
    if (step <= 0) throw new Error('Invalid step');

    const base = slash[0];
    if (base === '*') {
      const top = kind === 'dow' ? 6 : max;
      for (let v = min; v <= top; v += step) values.add(kind === 'dow' ? v % 7 : v);
    } else if (base.includes('-')) {
      const hy = base.split('-');
      if (hy.length !== 2 || !hy[0] || !hy[1]) throw new Error('Bad range');
      let a = parseAtom(hy[0], min, max, aliases, kind === 'dow');
      let b = parseAtom(hy[1], min, max, aliases, kind === 'dow');
      if (kind === 'dow') {
        if (a === 7 && b === 7) { values.add(0); continue; }
        if (b === 7 && a <= 6) {
          for (let v = a; v <= 7; v += step) values.add(v % 7);
          continue;
        }
        a = a % 7; b = b % 7;
      }
      const top = kind === 'dow' ? 6 : max;
      if (a <= b) {
        for (let v = a; v <= b; v += step) values.add(kind === 'dow' ? v % 7 : v);
      } else {
        const span = (top - a + 1) + (b - min + 1);
        for (let idx = 0; idx < span; idx += step) {
          const v = a + idx <= top ? a + idx : min + (a + idx - top - 1);
          values.add(kind === 'dow' ? v % 7 : v);
        }
      }
    } else {
      if (slash.length === 2) throw new Error('Scalar with step not allowed without range');
      const v = parseAtom(base, min, max, aliases, kind === 'dow');
      values.add(kind === 'dow' ? v % 7 : v);
    }
  }
  return { isWildcard, values, hasL, dowL, dowNth };
}

export function parseCron(expr) {
  if (typeof expr !== 'string') throw new Error('expr must be string');
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('Expected 5 fields');
  return {
    min: parseField(parts[0], 0, 59, null, 'min'),
    hour: parseField(parts[1], 0, 23, null, 'hour'),
    dom: parseField(parts[2], 1, 31, null, 'dom'),
    month: parseField(parts[3], 1, 12, MONTHS, 'month'),
    dow: parseField(parts[4], 0, 7, DOWS, 'dow'),
  };
}

function dayMatches(spec, y, m, d) {
  const dim = daysInMonth(y, m);
  if (d > dim) return false;
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const domHit = spec.dom.values.has(d) || (spec.dom.hasL && d === dim);
  let dowHit = spec.dow.values.has(w);
  if (!dowHit && spec.dow.dowL.has(w) && d + 7 > dim) dowHit = true;
  if (!dowHit) {
    for (const [wd, nth] of spec.dow.dowNth) {
      if (w === wd && Math.floor((d - 1) / 7) + 1 === nth) { dowHit = true; break; }
    }
  }
  if (spec.dom.isWildcard && spec.dow.isWildcard) return true;
  if (spec.dom.isWildcard) return dowHit;
  if (spec.dow.isWildcard) return domHit;
  return domHit || dowHit;
}

export function nextOccurrences(expr, startIsoUtc, count, options = {}) {
  const spec = parseCron(expr);
  if (count <= 0) return [];
  const startMs = Date.parse(startIsoUtc);
  if (!Number.isFinite(startMs)) throw new Error('Invalid startIsoUtc');

  const tz = options?.tzRule ?? { baseOffsetMinutes: 0 };
  const baseOff = Number(tz.baseOffsetMinutes ?? 0);
  const dstOff = tz.dstOffsetMinutes !== undefined ? Number(tz.dstOffsetMinutes) : baseOff;
  const dstStart = tz.dstStartUtc ? Date.parse(tz.dstStartUtc) : null;
  const dstEnd = tz.dstEndUtc ? Date.parse(tz.dstEndUtc) : null;
  const gapPolicy = options?.gapPolicy ?? 'skip';

  // Map nominal local (y, m, d, hr, mn) -> actual UTC instant (or null if skipped)
  function resolveLocalToUtc(y, m, d, hr, mn) {
    const wallMs = Date.UTC(y, m - 1, d, hr, mn, 0, 0);
    if (dstStart === null || dstEnd === null || dstOff === baseOff) {
      return wallMs - baseOff * 60000;
    }
    const gapMin = dstOff - baseOff; // > 0 for spring forward
    if (gapMin > 0) {
      const gapLocalStart = dstStart + baseOff * 60000;
      const gapLocalEnd = dstStart + dstOff * 60000;
      if (wallMs >= gapLocalStart && wallMs < gapLocalEnd) {
        return gapPolicy === 'shift_forward' ? dstStart : null;
      }
      const foldLocalStart = dstEnd + baseOff * 60000;
      const foldLocalEnd = dstEnd + dstOff * 60000;
      if (wallMs >= foldLocalStart && wallMs < foldLocalEnd) {
        // Ambiguous fold: ALWAYS choose first occurrence (DST offset)!
        return wallMs - dstOff * 60000;
      }
    }
    const uBase = wallMs - baseOff * 60000;
    const uDst = wallMs - dstOff * 60000;
    if (uDst >= dstStart && uDst < dstEnd) return uDst;
    return uBase;
  }

  const minHours = [...spec.hour.values].sort((a, b) => a - b);
  const minMins = [...spec.min.values].sort((a, b) => a - b);
  if (!minHours.length || !minMins.length || !spec.month.values.size) return [];

  // Start local date search 1 day before startMs (in min offset) to safely handle timezone offsets
  const minOff = Math.min(baseOff, dstOff);
  const seedLocal = new Date(startMs + minOff * 60000 - 86400000);
  let y = seedLocal.getUTCFullYear();
  let m = seedLocal.getUTCMonth() + 1;
  let d = seedLocal.getUTCDate();

  const found = new Set();
  const maxYear = y + 40;

  while (y <= maxYear) {
    if (!spec.month.values.has(m)) {
      m += 1; d = 1;
      if (m > 12) { m = 1; y += 1; }
      continue;
    }
    const dim = daysInMonth(y, m);
    while (d <= dim) {
      if (dayMatches(spec, y, m, d)) {
        for (const hr of minHours) {
          for (const mn of minMins) {
            const u = resolveLocalToUtc(y, m, d, hr, mn);
            if (u !== null && u > startMs) found.add(u);
          }
        }
        // Only stop early once we are safely > 2 days past the count-th candidate
        if (found.size >= count) {
          const sortedNow = [...found].sort((a, b) => a - b);
          const dayFloorUtc = Date.UTC(y, m - 1, d) - Math.max(baseOff, dstOff) * 60000;
          if (dayFloorUtc > sortedNow[count - 1] + 86400000) {
            return sortedNow.slice(0, count).map((t) => new Date(t).toISOString());
          }
        }
      }
      d += 1;
    }
    d = 1; m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return [...found].sort((a, b) => a - b).slice(0, count).map((t) => new Date(t).toISOString());
}
"""


def run_self_test() -> int:
    # Archetype 0: Basic UTC minute/hour/month/dow stepper (misses L/#, century 2100, and DST rules)
    naive_js = REFERENCE_SOLUTION.replace(
        "function isLeap(y) { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }",
        "function isLeap(y) { return y % 4 === 0; }"
    ).replace(
        "if (spec.dom.isWildcard && spec.dow.isWildcard) return true;\n  if (spec.dom.isWildcard) return dowHit;\n  if (spec.dow.isWildcard) return domHit;\n  return domHit || dowHit;",
        "return (spec.dom.isWildcard || domHit) && (spec.dow.isWildcard || dowHit);"
    ).replace(
        "if (dstStart === null || dstEnd === null || dstOff === baseOff) {",
        "if (true) {"
    )
    # Archetype 1: Handles Tier 1 + Tier 2, but ignores DST gap/fold rules
    subopt_js = REFERENCE_SOLUTION.replace(
        "if (dstStart === null || dstEnd === null || dstOff === baseOff) {",
        "if (true) {"
    )

    with tempfile.TemporaryDirectory() as tmp:
        p0 = Path(tmp) / "draft.mjs"
        p1 = Path(tmp) / "feasible.mjs"
        p2 = Path(tmp) / "optimal.mjs"
        p0.write_text(naive_js, encoding="utf-8")
        p1.write_text(subopt_js, encoding="utf-8")
        p2.write_text(REFERENCE_SOLUTION, encoding="utf-8")
        s0 = score_module(p0)
        s1 = score_module(p1)
        s2 = score_module(p2)

    assert s2["strict_pass"], f"REFERENCE_SOLUTION failed: {s2}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
    assert 35.0 <= s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
    print(json.dumps({
        "task_id": TASK_ID,
        "self_test": "PASS",
        "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]],
        "sparse_ms": s2["metrics"]["elapsed_sparse_ms"],
    }))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python score.py <workspace_or_file> | --self-test", file=sys.stderr)
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()

    target = Path(sys.argv[1])
    file_path = target / DELIVERABLE if target.is_dir() else target
    print(json.dumps(score_module(file_path), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

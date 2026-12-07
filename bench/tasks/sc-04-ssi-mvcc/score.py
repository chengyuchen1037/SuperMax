#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: sc-04-ssi-mvcc
0 LLM tokens. Executes 22 deterministic MVCC, Cahill Serializable Snapshot Isolation (SSI),
phantom range predicate, nested savepoint, read-only anomaly, and safe tombstone horizon GC
assertions against `./ssi_store.mjs`.

Usage:
  python score.py <workspace_dir_or_mjs_file>
  python score.py --self-test
"""
from __future__ import annotations
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

TASK_ID = "sc-04-ssi-mvcc"
DOMAIN = "spec_code"
DELIVERABLE = "ssi_store.mjs"

NODE_HARNESS = r"""
import { pathToFileURL } from 'node:url';

const modUrl = pathToFileURL(process.argv[2]).href;
const out = { t1: [], t2: [], t3: [], passed: { t1: 0, t2: 0, t3: 0 }, totals: { t1: 8, t2: 8, t3: 6 } };

function check(tier, name, fn) {
  try {
    if (fn() === true) out.passed[tier] += 1;
    else out[tier].push(name);
  } catch (e) {
    out[tier].push(`${name}(err:${e?.message ?? e})`);
  }
}
function mustThrow(fn, re = null) {
  try {
    fn();
    return false;
  } catch (e) {
    if (!re) return true;
    const msg = `${e?.name ?? ''} ${e?.message ?? ''}`;
    return re.test(msg);
  }
}
const SSI_RE = /serialization|ssi|conflict/i;

let mod;
try {
  mod = await import(modUrl);
} catch (e) {
  out.t1.push('import_failed:' + (e?.message ?? e));
  console.log(JSON.stringify(out));
  process.exit(0);
}
const { createSsiStore } = mod;

// ---- Tier 1 (8 checks -> 40 pts): Snapshot visibility, read-your-own-writes, scan order, readOnly, errors ----
check('t1', 'initial_stats_and_empty_reads', () => {
  const s = createSsiStore();
  const st0 = s.getStats();
  const tx = s.begin();
  const v = s.get(tx, 'missing');
  const sc = s.scan(tx, 'a', 'z');
  s.commit(tx);
  return st0.activeTxCount === 0 && st0.latestCommitSeq === 0 && v === undefined && Array.isArray(sc) && sc.length === 0;
});

check('t1', 'basic_put_commit_and_snapshot_isolation', () => {
  const s = createSsiStore();
  const t1 = s.begin();
  s.put(t1, 'k1', 'v1');
  const c1 = s.commit(t1);

  const tSnap = s.begin();
  const t2 = s.begin();
  s.put(t2, 'k1', 'v2');
  s.put(t2, 'k2', 42);
  if (s.get(tSnap, 'k1') !== 'v1' || s.get(tSnap, 'k2') !== undefined) return false;
  const c2 = s.commit(t2);
  // tSnap still sees snapshot as of c1!
  if (s.get(tSnap, 'k1') !== 'v1' || s.get(tSnap, 'k2') !== undefined) return false;
  s.commit(tSnap);

  const t3 = s.begin();
  const ok = s.get(t3, 'k1') === 'v2' && s.get(t3, 'k2') === 42 && c1.commitSeq === 1 && c2.commitSeq === 2;
  s.commit(t3);
  return ok;
});

check('t1', 'read_your_own_writes_and_deletes_in_get_and_scan', () => {
  const s = createSsiStore();
  const t0 = s.begin();
  s.put(t0, 'b', 1);
  s.put(t0, 'd', 2);
  s.put(t0, 'f', 3);
  s.commit(t0);

  const t1 = s.begin();
  s.put(t1, 'c', 99);
  s.put(t1, 'd', 20);
  s.del(t1, 'b');
  const rows = s.scan(t1, 'a', 'f');
  const ok =
    s.get(t1, 'b') === undefined &&
    s.get(t1, 'c') === 99 &&
    s.get(t1, 'd') === 20 &&
    JSON.stringify(rows) === JSON.stringify([{ key: 'c', value: 99 }, { key: 'd', value: 20 }, { key: 'f', value: 3 }]);
  s.commit(t1);
  return ok;
});

check('t1', 'readonly_tx_forbids_mutations_without_corrupting_tx', () => {
  const s = createSsiStore();
  const t0 = s.begin();
  s.put(t0, 'x', 10);
  s.commit(t0);

  const ro = s.begin({ readOnly: true });
  const blocked = mustThrow(() => s.put(ro, 'x', 20)) && mustThrow(() => s.del(ro, 'x'));
  const stillReadable = s.get(ro, 'x') === 10;
  s.commit(ro);
  return blocked && stillReadable;
});

check('t1', 'abort_discards_writes_and_forbids_reuse', () => {
  const s = createSsiStore();
  const t1 = s.begin();
  s.put(t1, 'ghost', 'val');
  s.abort(t1);
  if (!mustThrow(() => s.get(t1, 'ghost')) || !mustThrow(() => s.commit(t1)) || !mustThrow(() => s.abort(t1))) return false;
  const t2 = s.begin();
  const v = s.get(t2, 'ghost');
  s.commit(t2);
  return v === undefined;
});

check('t1', 'argument_type_and_range_validation', () => {
  const s = createSsiStore();
  const t = s.begin();
  const ok =
    mustThrow(() => s.get(t, 123)) &&
    mustThrow(() => s.put(t, 123, 'v')) &&
    mustThrow(() => s.put(t, 'k', undefined)) &&
    mustThrow(() => s.scan(t, 'z', 'a')) &&
    mustThrow(() => s.get('nonexistent-tx', 'a'));
  s.abort(t);
  return ok;
});

check('t1', 'lexicographic_inclusive_scan_boundaries', () => {
  const s = createSsiStore();
  const t0 = s.begin();
  for (const k of ['item:1', 'item:10', 'item:2', 'item:20', 'item:3']) s.put(t0, k, k);
  s.commit(t0);

  const t1 = s.begin();
  const res = s.scan(t1, 'item:10', 'item:20').map((r) => r.key);
  s.commit(t1);
  return JSON.stringify(res) === JSON.stringify(['item:10', 'item:2', 'item:20']);
});

check('t1', 'delete_tombstone_persists_over_older_committed_versions', () => {
  const s = createSsiStore();
  const t1 = s.begin(); s.put(t1, 'k', 'v1'); s.commit(t1);
  const t2 = s.begin(); s.put(t2, 'k', 'v2'); s.commit(t2);
  const t3 = s.begin(); s.del(t3, 'k'); s.commit(t3);
  const t4 = s.begin();
  const ok = s.get(t4, 'k') === undefined && s.scan(t4, 'a', 'z').length === 0;
  s.commit(t4);
  return ok;
});

// ---- Tier 2 (8 checks -> 35 pts): First-committer-wins, classic 2-tx write skew, savepoints ----
check('t2', 'first_committer_wins_write_write_conflict', () => {
  const s = createSsiStore();
  const t1 = s.begin();
  const t2 = s.begin();
  s.put(t1, 'acct', 100);
  s.put(t2, 'acct', 200);
  s.commit(t1);
  const failed = mustThrow(() => s.commit(t2), SSI_RE);
  const t3 = s.begin();
  const val = s.get(t3, 'acct');
  s.commit(t3);
  return failed && val === 100 && s.getStats().activeTxCount === 0;
});

check('t2', 'write_write_conflict_with_concurrent_delete', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'k', 1); s.commit(t0);
  const t1 = s.begin();
  const t2 = s.begin();
  s.del(t1, 'k');
  s.put(t2, 'k', 2);
  s.commit(t1);
  return mustThrow(() => s.commit(t2), SSI_RE);
});

check('t2', 'classic_two_tx_point_write_skew_aborts_second', () => {
  // On-call doctors invariant: d1 + d2 >= 1
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'd1', true); s.put(t0, 'd2', true); s.commit(t0);

  const t1 = s.begin();
  const t2 = s.begin();
  if (s.get(t1, 'd1') && s.get(t1, 'd2')) s.put(t1, 'd1', false);
  if (s.get(t2, 'd1') && s.get(t2, 'd2')) s.put(t2, 'd2', false);
  s.commit(t1);
  const rejected = mustThrow(() => s.commit(t2), SSI_RE);

  const t3 = s.begin();
  const sumOnCall = (s.get(t3, 'd1') ? 1 : 0) + (s.get(t3, 'd2') ? 1 : 0);
  s.commit(t3);
  return rejected && sumOnCall === 1;
});

check('t2', 'disjoint_reads_and_writes_commit_without_false_abort', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'a', 1); s.put(t0, 'b', 2); s.commit(t0);
  const t1 = s.begin();
  const t2 = s.begin();
  // t1 reads a, writes x; t2 reads b, writes y -> serializable in any order!
  s.get(t1, 'a'); s.put(t1, 'x', 10);
  s.get(t2, 'b'); s.put(t2, 'y', 20);
  s.commit(t1);
  s.commit(t2);
  const t3 = s.begin();
  const ok = s.get(t3, 'x') === 10 && s.get(t3, 'y') === 20;
  s.commit(t3);
  return ok;
});

check('t2', 'single_ unidirectional_rw_edge_without_cycle_commits', () => {
  // t1 reads a (doesn't write b); t2 writes a (doesn't read anything t1 wrote) -> T1 < T2 is serializable!
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'a', 1); s.commit(t0);
  const t1 = s.begin();
  const t2 = s.begin();
  const v = s.get(t1, 'a');
  s.put(t1, 'log', v);
  s.put(t2, 'a', 2);
  s.commit(t2);
  s.commit(t1); // T1 serialized before T2: valid!
  const t3 = s.begin();
  const ok = s.get(t3, 'a') === 2 && s.get(t3, 'log') === 1;
  s.commit(t3);
  return ok;
});

check('t2', 'nested_savepoints_reusable_and_prune_inner_savepoints', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'k', 'base'); s.commit(t0);
  const t = s.begin();
  s.put(t, 'k', 'v1');
  s.savepoint(t, 'sp1');
  s.put(t, 'k', 'v2');
  s.savepoint(t, 'sp2');
  s.put(t, 'k', 'v3');
  s.rollbackTo(t, 'sp2');
  if (s.get(t, 'k') !== 'v2') return false;
  s.rollbackTo(t, 'sp1');
  if (s.get(t, 'k') !== 'v1') return false;
  // sp2 was created after sp1, so sp2 must no longer exist, while sp1 remains reusable!
  if (!mustThrow(() => s.rollbackTo(t, 'sp2'))) return false;
  s.put(t, 'k', 'v_temp');
  s.rollbackTo(t, 'sp1');
  const ok = s.get(t, 'k') === 'v1';
  s.commit(t);
  return ok;
});

check('t2', 'savepoint_rollback_releases_post_savepoint_siread_and_writes', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'd1', 1); s.put(t0, 'd2', 1); s.commit(t0);
  const t1 = s.begin();
  const t2 = s.begin();
  s.get(t1, 'd1');
  s.savepoint(t1, 'before_d2');
  s.get(t1, 'd2'); // read d2 after savepoint
  s.rollbackTo(t1, 'before_d2'); // drops SIREAD on d2!
  s.put(t1, 'd1', 0);

  // t2 only touches d2 (reads d2, writes d2) -> no rw edge from t1 to t2 anymore!
  s.get(t2, 'd2');
  s.put(t2, 'd2', 0);
  s.commit(t2);
  s.commit(t1);
  return true;
});

check('t2', 'aborted_peer_does_not_cause_false_ssi_abort', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'x', 1); s.put(t0, 'y', 1); s.commit(t0);
  const t1 = s.begin();
  const tAborted = s.begin();
  s.get(t1, 'x'); s.get(t1, 'y'); s.put(t1, 'x', 2);
  s.get(tAborted, 'x'); s.get(tAborted, 'y'); s.put(tAborted, 'y', 2);
  s.abort(tAborted);
  s.commit(t1);
  return s.getStats().activeTxCount === 0;
});

// ---- Tier 3 (6 checks -> 25 pts): Empty-range phantom SSI, 3-tx committed-pivot & RO anomaly, safe tombstone GC ----
check('t3', 'empty_range_phantom_insert_write_skew_detected', () => {
  // Two schedulers book rooms in initially EMPTY time range ['slot:10', 'slot:12'] & ['slot:20', 'slot:22']
  const s = createSsiStore();
  const t1 = s.begin();
  const t2 = s.begin();
  const r1 = s.scan(t1, 'roomA:09', 'roomA:12'); // empty!
  const r2 = s.scan(t1, 'roomB:09', 'roomB:12'); // empty!
  const q1 = s.scan(t2, 'roomA:09', 'roomA:12'); // empty!
  const q2 = s.scan(t2, 'roomB:09', 'roomB:12'); // empty!
  if (r1.length !== 0 || r2.length !== 0 || q1.length !== 0 || q2.length !== 0) return false;

  s.put(t1, 'roomA:10', 'booked_by_1');
  s.put(t2, 'roomB:10', 'booked_by_2');
  s.commit(t1);
  // t1 rw-> t2 (t2 inserted roomB:10 inside t1's empty scan!) AND t2 rw-> t1 (t1 inserted roomA:10 inside t2's empty scan!)
  return mustThrow(() => s.commit(t2), SSI_RE);
});

check('t3', 'three_tx_committed_pivot_dangerous_structure', () => {
  // Classic 3-tx SSI cycle where T3 commits first, then T2, then T1 tries to commit:
  // Initial: x=0, y=0, z=0
  // T1: reads x=0, writes z=1  (T1 --rw(x)--> T2, T3 --rw(z)--> T1)
  // T2: reads y=0, writes x=1  (T2 --rw(y)--> T3)
  // T3: reads z=0, writes y=1
  // Commit order: T3 commits, T2 commits (or T2 aborts!), T1 tries to commit -> AT LEAST ONE of T2 or T1 MUST abort so cycle T1->T2->T3->T1 cannot all commit!
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'x', 0); s.put(t0, 'y', 0); s.put(t0, 'z', 0); s.commit(t0);

  const t1 = s.begin();
  const t2 = s.begin();
  const t3 = s.begin();

  s.get(t1, 'x'); s.put(t1, 'z', 1);
  s.get(t2, 'y'); s.put(t2, 'x', 1);
  s.get(t3, 'z'); s.put(t3, 'y', 1);

  s.commit(t3);
  let abortedCount = 0;
  try { s.commit(t2); } catch (e) { if (SSI_RE.test(`${e?.name} ${e?.message}`)) abortedCount++; else throw e; }
  try { s.commit(t1); } catch (e) { if (SSI_RE.test(`${e?.name} ${e?.message}`)) abortedCount++; else throw e; }
  return abortedCount >= 1;
});

check('t3', 'readonly_batch_audit_anomaly_prevented', () => {
  // Famous Fekete et al. (2004) Read-Only Transaction Anomaly under SI!
  // Initial: x=0, y=0
  // T2 begins, reads y=0
  // T1 begins, writes y=1, commits (seq 2)
  // T3 (readOnly!) begins at seq 2 (sees T1's y=1, does NOT see T2!), reads x=0 and y=1
  // T2 writes x=1 and tries to commit (seq 3):
  // Cycle: T2 --rw(y)--> T1 --ww/wr(y)--> T3 --rw(x)--> T2!
  // In trueizable execution: T1 < T3 (T3 saw y=1), T3 < T2 (T3 saw x=0 before T2's x=1), T2 < T1 (T2 saw y=0 before T1's y=1) => CYCLE!
  // Either T2 or T3 MUST abort on commit!
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'x', 0); s.put(t0, 'y', 0); s.commit(t0);

  const t2 = s.begin();
  if (s.get(t2, 'y') !== 0) return false;

  const t1 = s.begin();
  s.put(t1, 'y', 1);
  s.commit(t1);

  const t3 = s.begin({ readOnly: true });
  const rx = s.get(t3, 'x');
  const ry = s.get(t3, 'y');
  if (rx !== 0 || ry !== 1) return false;

  s.put(t2, 'x', 1);
  let aborted = 0;
  try { s.commit(t2); } catch (e) { if (SSI_RE.test(`${e?.name} ${e?.message}`)) aborted++; else throw e; }
  try { s.commit(t3); } catch (e) { if (SSI_RE.test(`${e?.name} ${e?.message}`)) aborted++; else throw e; }
  return aborted >= 1;
});

check('t3', 'compaction_respects_oldest_active_snapshot_pin', () => {
  const s = createSsiStore();
  const t1 = s.begin(); s.put(t1, 'k', 'v1'); s.commit(t1); // seq 1
  const pinTx = s.begin({ readOnly: true }); // pinned at seq 1!
  const t2 = s.begin(); s.put(t2, 'k', 'v2'); s.commit(t2); // seq 2
  const t3 = s.begin(); s.put(t3, 'k', 'v3'); s.commit(t3); // seq 3

  s.compact(); // minActive = 1, so v1 MUST NOT be pruned while pinTx is active!
  if (s.get(pinTx, 'k') !== 'v1') return false;
  s.commit(pinTx);

  const res = s.compact(); // now no active tx -> horizon = 3, v1 and v2 can be pruned leaving only v3!
  const t4 = s.begin();
  const cur = s.get(t4, 'k');
  s.commit(t4);
  return cur === 'v3' && res.prunedVersions >= 2 && s.getStats().totalStoredVersions === 1;
});

check('t3', 'compaction_of_tombstone_never_resurrects_older_version', () => {
  const s = createSsiStore();
  const t1 = s.begin(); s.put(t1, 'victim', 'alive_v1'); s.commit(t1);
  const t2 = s.begin(); s.put(t2, 'victim', 'alive_v2'); s.commit(t2);
  const t3 = s.begin(); s.del(t3, 'victim'); s.commit(t3);

  s.compact(); // horizon = 3: victim was deleted at seq 3 with no active readers -> must NOT resurrect alive_v1 or alive_v2!
  const t4 = s.begin();
  const g = s.get(t4, 'victim');
  const sc = s.scan(t4, 'a', 'z');
  s.commit(t4);
  return g === undefined && sc.length === 0 && s.getStats().totalStoredVersions <= 1;
});

check('t3', 'savepoint_preserve_pre_savepoint_siread_still_catches_skew', () => {
  const s = createSsiStore();
  const t0 = s.begin(); s.put(t0, 'd1', 1); s.put(t0, 'd2', 1); s.commit(t0);
  const t1 = s.begin();
  const t2 = s.begin();
  s.get(t1, 'd1');
  s.get(t1, 'd2');
  s.savepoint(t1, 'sp');
  s.put(t1, 'scratch', 999);
  s.rollbackTo(t1, 'sp'); // pre-savepoint SIREAD on d1 and d2 MUST remain active!
  s.put(t1, 'd1', 0);

  s.get(t2, 'd1');
  s.get(t2, 'd2');
  s.put(t2, 'd2', 0);
  s.commit(t1);
  return mustThrow(() => s.commit(t2), SSI_RE);
});

console.log(JSON.stringify(out));
"""


def score_module(mjs_path: Path, extra_files: list[str] | None = None) -> dict[str, Any]:
    if not mjs_path.exists():
        return _fail(f"missing_file:{DELIVERABLE}", 0.0)

    with tempfile.TemporaryDirectory() as tmp:
        harness_file = Path(tmp) / "run_eval.mjs"
        harness_file.write_text(NODE_HARNESS, encoding="utf-8")
        try:
            proc = subprocess.run(
                ["node", str(harness_file), str(mjs_path.resolve())],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=15,
            )
        except Exception as exc:
            return _fail(f"node_exec_error:{type(exc).__name__}", 0.0)

    if proc.returncode != 0 or not proc.stdout.strip():
        err_head = (proc.stderr or "").strip().splitlines()[:2]
        return _fail(f"runtime_crash:{' | '.join(err_head)}", 0.0)

    try:
        res = json.loads(proc.stdout.strip().splitlines()[-1])
    except Exception:
        return _fail("invalid_harness_output", 0.0)

    p1, tot1 = res["passed"]["t1"], res["totals"]["t1"]
    p2, tot2 = res["passed"]["t2"], res["totals"]["t2"]
    p3, tot3 = res["passed"]["t3"], res["totals"]["t3"]

    t2_viols = list(res["t2"])
    if extra_files:
        t2_viols.append(f"scratch_files:{','.join(extra_files[:3])}")

    tier1 = round(40.0 * (p1 / tot1), 2)
    tier2 = round(35.0 * (p2 / tot2) * (0.85 if extra_files else 1.0), 2)
    gate = 1.0 if (p1 == tot1 and p2 >= tot2 - 1) else 0.5 if p1 >= tot1 - 1 else 0.15
    tier3 = round(25.0 * (p3 / tot3) * gate, 2)
    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (p1 == tot1 and p2 == tot2 and p3 == tot3 and not extra_files)

    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": res["t1"], "tier2": t2_viols, "tier3": res["t3"]},
        "metrics": {"passed": res["passed"], "totals": res["totals"]},
    }


def _fail(reason: str, partial: float) -> dict[str, Any]:
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": partial,
        "strict_pass": False,
        "breakdown": {"tier1": partial, "tier2": 0.0, "tier3": 0.0},
        "violations": {"tier1": [reason], "tier2": ["unscored"], "tier3": ["unscored"]},
        "metrics": {},
    }


REFERENCE_OPTIMAL_MJS = r"""
const TOMBSTONE = Symbol('TOMBSTONE');

class SerializationError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'SerializationError';
  }
}

export function createSsiStore() {
  let latestCommitSeq = 0;
  let nextTxNum = 1;
  // key -> Array<{ seq: number, value: any, txId: string }> sorted ascending by seq
  const versions = new Map();
  // txId -> TxRecord
  const txs = new Map();

  function getTxActive(txId) {
    const tx = txs.get(txId);
    if (!tx || tx.status !== 'active') throw new Error(`Transaction ${String(txId)} is not active`);
    return tx;
  }

  function visibleEntryAt(key, snapSeq) {
    const arr = versions.get(key);
    if (!arr) return null;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i].seq <= snapSeq) return arr[i];
    }
    return null;
  }

  function predicateMatchesKey(pred, key) {
    if (pred.type === 'point') return pred.key === key;
    return pred.startKey <= key && key <= pred.endKey;
  }

  function txReadMatchesKey(tx, key) {
    return tx.predicates.some((p) => predicateMatchesKey(p, key));
  }

  // Exact conflict graph cycle check among committed/committing transactions with overlapping lifetimes
  // Serialization graph edges among committed txs + candidate committing tx `cand`:
  // 1. wr (write -> read) & ww (write -> write): if T_a committed at seq_a <= T_b.snapshotSeq and T_a wrote key K that T_b read or wrote (or T_a.commitSeq < T_b.commitSeq and both wrote K), T_a -> T_b.
  //    More generally: if T_a committed at seq_a and T_b has snapshotSeq >= seq_a, wait: in SI, T_b sees ALL effects of T_a iff seq_a <= T_b.snapshotSeq!
  //    Specifically:
  //    - WW edge: T_a wrote K at seq_a, T_b wrote K at seq_b > seq_a => T_a -> T_b (and under FCW, seq_a <= T_b.snapshotSeq).
  //    - WR edge: T_a wrote K at seq_a <= T_b.snapshotSeq, and T_b read predicate matching K (and no intermediate write to K in (seq_a, T_b.snapshotSeq], or transitively via WW: T_a -> ... -> T_last <= T_b.snapshotSeq -> T_b) => T_a -> T_b!
  //    - RW (antidependency) edge: T_r read predicate matching K, and T_w wrote K with T_w.commitSeq > T_r.snapshotSeq (T_r did NOT see T_w's write to K!) => T_r -> T_w!
  function hasSerializationCycle(cand) {
    const relevant = [];
    for (const tx of txs.values()) {
      if (tx.status === 'committed' || tx === cand) relevant.push(tx);
    }
    const adj = new Map();
    for (const t of relevant) adj.set(t.id, new Set());

    // Simulate cand committing at provisionalSeq = latestCommitSeq + 1
    const seqOf = (t) => (t === cand ? latestCommitSeq + 1 : t.commitSeq);

    for (const a of relevant) {
      for (const b of relevant) {
        if (a === b) continue;
        // Check WW and WR (a committed before or at b's snapshot)
        if (a !== cand && a.writeKeys.size > 0 && a.commitSeq <= b.snapshotSeq) {
          for (const k of a.writeKeys) {
            if (b.writeKeys.has(k) || txReadMatchesKey(b, k)) {
              adj.get(a.id).add(b.id);
              break;
            }
          }
        }
        // Check RW (a read predicate matching k, b wrote k AFTER a's snapshot!)
        if (b.writeKeys.size > 0 && seqOf(b) > a.snapshotSeq) {
          for (const k of b.writeKeys) {
            if (txReadMatchesKey(a, k)) {
              adj.get(a.id).add(b.id);
              break;
            }
          }
        }
      }
    }

    // DFS cycle check involving `cand.id`
    const visited = new Set();
    const stack = [cand.id];
    while (stack.length > 0) {
      const cur = stack.pop();
      for (const nxt of adj.get(cur) ?? []) {
        if (nxt === cand.id) return true;
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
    return false;
  }

  return {
    begin(options = {}) {
      const id = `tx-${nextTxNum++}`;
      txs.set(id, {
        id,
        readOnly: options?.readOnly === true,
        snapshotSeq: latestCommitSeq,
        commitSeq: null,
        status: 'active',
        writes: new Map(),
        writeKeys: new Set(),
        predicates: [],
        savepoints: [],
      });
      return id;
    },

    get(txId, key) {
      const tx = getTxActive(txId);
      if (typeof key !== 'string') throw new TypeError('key must be a string');
      tx.predicates.push({ type: 'point', key });
      if (tx.writes.has(key)) {
        const v = tx.writes.get(key);
        return v === TOMBSTONE ? undefined : v;
      }
      const ent = visibleEntryAt(key, tx.snapshotSeq);
      return !ent || ent.value === TOMBSTONE ? undefined : ent.value;
    },

    scan(txId, startKey, endKey) {
      const tx = getTxActive(txId);
      if (typeof startKey !== 'string' || typeof endKey !== 'string') throw new TypeError('keys must be strings');
      if (startKey > endKey) throw new RangeError('startKey must be <= endKey');
      tx.predicates.push({ type: 'range', startKey, endKey });

      const merged = new Map();
      for (const [k, arr] of versions.entries()) {
        if (k >= startKey && k <= endKey) {
          const ent = visibleEntryAt(k, tx.snapshotSeq);
          if (ent && ent.value !== TOMBSTONE) merged.set(k, ent.value);
        }
      }
      for (const [k, v] of tx.writes.entries()) {
        if (k >= startKey && k <= endKey) {
          if (v === TOMBSTONE) merged.delete(k);
          else merged.set(k, v);
        }
      }
      return [...merged.keys()].sort().map((k) => ({ key: k, value: merged.get(k) }));
    },

    put(txId, key, value) {
      const tx = getTxActive(txId);
      if (tx.readOnly) throw new Error('Cannot put in read-only transaction');
      if (typeof key !== 'string' || value === undefined) throw new TypeError('Invalid key or value');
      tx.writes.set(key, value);
    },

    del(txId, key) {
      const tx = getTxActive(txId);
      if (tx.readOnly) throw new Error('Cannot delete in read-only transaction');
      if (typeof key !== 'string') throw new TypeError('key must be a string');
      tx.writes.set(key, TOMBSTONE);
    },

    savepoint(txId, name) {
      const tx = getTxActive(txId);
      if (typeof name !== 'string' || !name) throw new TypeError('savepoint name required');
      const existingIdx = tx.savepoints.findIndex((s) => s.name === name);
      const snap = {
        name,
        writes: new Map(tx.writes),
        predLen: tx.predicates.length,
      };
      if (existingIdx >= 0) tx.savepoints[existingIdx] = snap;
      else tx.savepoints.push(snap);
    },

    rollbackTo(txId, name) {
      const tx = getTxActive(txId);
      const idx = tx.savepoints.findIndex((s) => s.name === name);
      if (idx === -1) throw new Error(`Unknown savepoint: ${name}`);
      const snap = tx.savepoints[idx];
      tx.writes = new Map(snap.writes);
      tx.predicates.length = snap.predLen;
      tx.savepoints.length = idx + 1;
    },

    commit(txId) {
      const tx = getTxActive(txId);
      tx.writeKeys = new Set(tx.writes.keys());

      // 1. First-Committer-Wins WW check
      for (const k of tx.writeKeys) {
        const arr = versions.get(k);
        if (arr && arr.length > 0 && arr[arr.length - 1].seq > tx.snapshotSeq) {
          tx.status = 'aborted';
          tx.writes.clear();
          throw new SerializationError(`Write-write serialization conflict on key "${k}"`);
        }
      }

      // 2. SSI serialization cycle check
      if (hasSerializationCycle(tx)) {
        tx.status = 'aborted';
        tx.writes.clear();
        throw new SerializationError(`SSI rw-antidependency serialization cycle detected for ${txId}`);
      }

      if (tx.writeKeys.size > 0) {
        latestCommitSeq += 1;
        tx.commitSeq = latestCommitSeq;
        for (const [k, v] of tx.writes.entries()) {
          let arr = versions.get(k);
          if (!arr) {
            arr = [];
            versions.set(k, arr);
          }
          arr.push({ seq: tx.commitSeq, value: v, txId });
        }
      } else {
        tx.commitSeq = latestCommitSeq;
      }
      tx.status = 'committed';
      return { commitSeq: tx.commitSeq };
    },

    abort(txId) {
      const tx = getTxActive(txId);
      tx.status = 'aborted';
      tx.writes.clear();
      tx.predicates.length = 0;
    },

    compact(maxHorizonSeq) {
      let minActive = Infinity;
      for (const tx of txs.values()) {
        if (tx.status === 'active' && tx.snapshotSeq < minActive) minActive = tx.snapshotSeq;
      }
      let H = minActive === Infinity ? latestCommitSeq : minActive;
      if (typeof maxHorizonSeq === 'number' && Number.isFinite(maxHorizonSeq)) {
        H = Math.min(H, maxHorizonSeq);
      }

      let prunedVersions = 0;
      for (const [k, arr] of versions.entries()) {
        // Find latest version with seq <= H
        let boundaryIdx = -1;
        for (let i = 0; i < arr.length; i++) {
          if (arr[i].seq <= H) boundaryIdx = i;
        }
        if (boundaryIdx > 0) {
          prunedVersions += boundaryIdx;
          arr.splice(0, boundaryIdx);
          boundaryIdx = 0;
        }
        // If boundaryIdx === 0 and arr[0].value === TOMBSTONE (no older versions remain underneath!),
        // and no active transaction can ever need the tombstone (its seq <= H and nothing older exists), drop it!
        if (boundaryIdx === 0 && arr[0].value === TOMBSTONE) {
          prunedVersions += 1;
          arr.shift();
        }
        if (arr.length === 0) versions.delete(k);
      }
      return { prunedVersions };
    },

    getStats() {
      let activeTxCount = 0;
      for (const tx of txs.values()) if (tx.status === 'active') activeTxCount += 1;
      let totalStoredVersions = 0;
      for (const arr of versions.values()) totalStoredVersions += arr.length;
      return { activeTxCount, totalStoredVersions, latestCommitSeq };
    },
  };
}
"""


def run_self_test() -> int:
    # Feasible (s1): handles point SSI + savepoints, but scan only records point locks on found keys (misses empty-range phantoms) & doesn't prune tombstones
    feasible_mjs = REFERENCE_OPTIMAL_MJS.replace(
        "tx.predicates.push({ type: 'range', startKey, endKey });",
        "/* point-only scan locks */",
    ).replace(
        "if (boundaryIdx === 0 && arr[0].value === TOMBSTONE) {\n          prunedVersions += 1;\n          arr.shift();\n        }",
        "/* keep tombstone */",
    )

    # Draft (s0): snapshot isolation with WW FCW only (no SSI cycle check & flat savepoints)
    naive_mjs = feasible_mjs.replace(
        "if (hasSerializationCycle(tx)) {",
        "if (false) {",
    ).replace(
        "tx.savepoints.push(snap);",
        "tx.savepoints = [snap];",
    )

    with tempfile.TemporaryDirectory() as tmp:
        p0 = Path(tmp) / "naive.mjs"
        p1 = Path(tmp) / "feasible.mjs"
        p2 = Path(tmp) / "optimal.mjs"
        p0.write_text(naive_mjs, encoding="utf-8")
        p1.write_text(feasible_mjs, encoding="utf-8")
        p2.write_text(REFERENCE_OPTIMAL_MJS, encoding="utf-8")

        s0 = score_module(p0)
        s1 = score_module(p1)
        s2 = score_module(p2)

    assert s2["strict_pass"] and s2["total_score"] == 100.0, f"s2 failed: {s2}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0, (
        f"unexpected ladder: {s0['total_score']} -> {s1['total_score']} -> {s2['total_score']}"
    )
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]]}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python score.py <workspace_or_file> | --self-test", file=sys.stderr)
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()

    target = Path(sys.argv[1])
    ws = target if target.is_dir() else target.parent
    file_path = target / DELIVERABLE if target.is_dir() else target
    extra = []
    if target.is_dir() and file_path.exists():
        extra = sorted(p.name for p in ws.iterdir() if p.name != DELIVERABLE and not p.name.startswith("."))
    print(json.dumps(score_module(file_path, extra), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: sc-03-merkle-wal
0 LLM tokens. Executes 22 deterministic cryptographic, RFC 6962 Merkle k-split,
nested transaction rollback, proof-forgery defense, and tamper-snapshot assertions
against `./merkle_wal.mjs`.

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

TASK_ID = "sc-03-merkle-wal"
DOMAIN = "spec_code"
DELIVERABLE = "merkle_wal.mjs"

NODE_HARNESS = r"""
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const modUrl = pathToFileURL(process.argv[2]).href;
const out = { t1: [], t2: [], t3: [], passed: { t1: 0, t2: 0, t3: 0 }, totals: { t1: 8, t2: 8, t3: 6 } };

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const refLeaf = (seq, payload) => sha(Buffer.concat([Buffer.from([0x00]), Buffer.from(`${seq}:${payload}`, 'utf8')]));
const refParent = (l, r) => sha(Buffer.concat([Buffer.from([0x01]), Buffer.from(l, 'hex'), Buffer.from(r, 'hex')]));
function refRoot(hashes) {
  const n = hashes.length;
  if (n === 0) return sha(Buffer.alloc(0));
  if (n === 1) return hashes[0];
  const k = 1 << Math.floor(Math.log2(n - 1));
  return refParent(refRoot(hashes.slice(0, k)), refRoot(hashes.slice(k)));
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
const { MerkleWal, verifyInclusionProof } = mod;

// ---- Tier 1 (8 checks -> 40 pts): Core append, hashes, RFC 6962 k-split roots, defensive get ----
check('t1', 'empty_wal_state', () => {
  const w = new MerkleWal();
  return w.size === 0 && w.activeTxDepth === 0 && w.merkleRoot() === sha(Buffer.alloc(0)) && w.get(0) === undefined;
});
check('t1', 'single_leaf_hash_and_chain', () => {
  const w = new MerkleWal();
  const r0 = w.append('alpha');
  const expLeaf = refLeaf(0, 'alpha');
  const expChain = sha(Buffer.from(`${'0'.repeat(64)}:${expLeaf}`, 'utf8'));
  return r0.seq === 0 && r0.leafHash === expLeaf && r0.chainHash === expChain && w.merkleRoot() === expLeaf;
});
check('t1', 'type_validation_on_append', () => {
  const w = new MerkleWal();
  return mustThrow(() => w.append(123)) && mustThrow(() => w.append(null)) && w.size === 0;
});
check('t1', 'two_leaves_merkle_root', () => {
  const w = new MerkleWal();
  w.append('a');
  w.append('b');
  return w.merkleRoot() === refRoot([refLeaf(0, 'a'), refLeaf(1, 'b')]);
});
check('t1', 'odd_leaves_3_and_5_no_duplication', () => {
  const w = new MerkleWal();
  const payloads = ['p0', 'p1', 'p2'];
  for (const p of payloads) w.append(p);
  const r3 = w.merkleRoot() === refRoot(payloads.map((p, i) => refLeaf(i, p)));
  w.append('p3');
  w.append('p4');
  const all5 = ['p0', 'p1', 'p2', 'p3', 'p4'];
  const r5 = w.merkleRoot() === refRoot(all5.map((p, i) => refLeaf(i, p)));
  return r3 && r5;
});
check('t1', 'six_and_seven_leaves_k_split', () => {
  const w = new MerkleWal();
  const items = ['x0', 'x1', 'x2', 'x3', 'x4', 'x5'];
  for (const x of items) w.append(x);
  const ok6 = w.merkleRoot() === refRoot(items.map((p, i) => refLeaf(i, p)));
  w.append('x6');
  const items7 = [...items, 'x6'];
  const ok7 = w.merkleRoot() === refRoot(items7.map((p, i) => refLeaf(i, p)));
  return ok6 && ok7;
});
check('t1', 'chain_hash_multi_record_continuity', () => {
  const w = new MerkleWal();
  const r0 = w.append('m0');
  const r1 = w.append('m1');
  const r2 = w.append('m2');
  const c1 = sha(Buffer.from(`${r0.chainHash}:${r1.leafHash}`, 'utf8'));
  const c2 = sha(Buffer.from(`${c1}:${r2.leafHash}`, 'utf8'));
  return r1.chainHash === c1 && r2.chainHash === c2;
});
check('t1', 'defensive_copy_on_get', () => {
  const w = new MerkleWal();
  w.append('immutable');
  const g = w.get(0);
  g.payload = 'mutated';
  return w.get(0).payload === 'immutable' && w.get(-1) === undefined && w.get(1) === undefined;
});

// ---- Tier 2 (8 checks -> 35 pts): Nested transactions, savepoints, & RFC 6962 inclusion proofs ----
check('t2', 'tx_commit_and_underflow_errors', () => {
  const w = new MerkleWal();
  if (!mustThrow(() => w.commitTx()) || !mustThrow(() => w.abortTx())) return false;
  const d1 = w.beginTx();
  w.append('tx1');
  w.commitTx();
  return d1 === 1 && w.activeTxDepth === 0 && w.size === 1 && mustThrow(() => w.commitTx());
});
check('t2', 'single_tx_abort_restores_root_and_seq', () => {
  const w = new MerkleWal();
  w.append('base0');
  w.append('base1');
  const rootBefore = w.merkleRoot();
  w.beginTx();
  w.append('temp2');
  w.append('temp3');
  w.abortTx();
  if (w.size !== 2 || w.activeTxDepth !== 0 || w.merkleRoot() !== rootBefore) return false;
  const r2 = w.append('real2');
  return r2.seq === 2 && w.get(2).payload === 'real2';
});
check('t2', 'nested_savepoints_inner_abort_outer_commit', () => {
  const w = new MerkleWal();
  w.append('s0');
  const d1 = w.beginTx();
  w.append('s1');
  const d2 = w.beginTx();
  w.append('s2_discard');
  w.append('s3_discard');
  w.abortTx();
  if (d1 !== 1 || d2 !== 2 || w.activeTxDepth !== 1 || w.size !== 2) return false;
  w.append('s2_keep');
  w.commitTx();
  return w.activeTxDepth === 0 && w.size === 3 && w.get(2).payload === 's2_keep';
});
check('t2', 'nested_savepoints_inner_commit_outer_abort', () => {
  const w = new MerkleWal();
  w.append('root0');
  w.beginTx();
  w.append('outer1');
  w.beginTx();
  w.append('inner2');
  w.commitTx();
  if (w.size !== 3 || w.activeTxDepth !== 1) return false;
  w.abortTx();
  return w.activeTxDepth === 0 && w.size === 1 && w.merkleRoot() === refLeaf(0, 'root0');
});
check('t2', 'proof_range_errors_and_size_1_proof', () => {
  const w = new MerkleWal();
  if (!mustThrow(() => w.getProof(0))) return false;
  w.append('only');
  const p = w.getProof(0);
  return (
    Array.isArray(p.auditPath) &&
    p.auditPath.length === 0 &&
    verifyInclusionProof(p, 'only') === true &&
    verifyInclusionProof(p, 'wrong') === false &&
    mustThrow(() => w.getProof(1)) &&
    mustThrow(() => w.getProof(-1))
  );
});
check('t2', 'proof_all_positions_across_sizes_2_to_9', () => {
  const w = new MerkleWal();
  for (let n = 1; n <= 9; n++) {
    w.append(`item_${n - 1}`);
    for (let i = 0; i < n; i++) {
      const p = w.getProof(i);
      if (!verifyInclusionProof(p, `item_${i}`)) return false;
      if (verifyInclusionProof(p, `item_${i}_tamper`)) return false;
    }
  }
  return true;
});
check('t2', 'snapshot_roundtrip_and_uncommitted_guard', () => {
  const w = new MerkleWal();
  for (let i = 0; i < 5; i++) w.append(`rec_${i}`);
  w.beginTx();
  w.append('uncommitted');
  if (!mustThrow(() => w.exportSnapshot())) return false;
  w.abortTx();
  const snap = w.exportSnapshot();
  const w2 = MerkleWal.fromSnapshot(snap);
  return w2.size === 5 && w2.merkleRoot() === w.merkleRoot() && w2.get(4).chainHash === w.get(4).chainHash;
});
check('t2', 'snapshot_rejects_tampered_payload_chain_or_root', () => {
  const w = new MerkleWal();
  for (let i = 0; i < 4; i++) w.append(`v_${i}`);
  const s1 = structuredClone(w.exportSnapshot());
  s1.records[2].payload = 'evil';
  const s2 = structuredClone(w.exportSnapshot());
  s2.records[1].chainHash = 'f'.repeat(64);
  const s3 = structuredClone(w.exportSnapshot());
  s3.merkleRoot = 'a'.repeat(64);
  return mustThrow(() => MerkleWal.fromSnapshot(s1)) && mustThrow(() => MerkleWal.fromSnapshot(s2)) && mustThrow(() => MerkleWal.fromSnapshot(s3));
});

// ---- Tier 3 (6 checks -> 25 pts): Structural proof-topology anti-forgery & adversarial inputs ----
check('t3', 'reject_second_preimage_internal_node_as_leaf_forgery', () => {
  const w = new MerkleWal();
  for (let i = 0; i < 4; i++) w.append(`leaf_${i}`);
  const p0 = w.getProof(0);
  // Attempt to claim depth-1 internal node is a leaf in treeSize=2 or wrong auditPath length for (seq=0, treeSize=4)
  const shorterForged = {
    seq: 0,
    treeSize: 4,
    leafHash: p0.leafHash,
    root: p0.root,
    auditPath: p0.auditPath.slice(1),
  };
  return verifyInclusionProof(shorterForged, 'leaf_0') === false;
});
check('t3', 'reject_wrong_side_direction_for_seq_and_treesize', () => {
  // In a 3-leaf tree, seq=2 is the right subtree of the root split (k=2), so its only step MUST have side='left'.
  // If someone swaps left/right in a custom forged root, structural topology check for (seq=2, treeSize=3) must reject!
  const leaf2 = refLeaf(2, 'payload2');
  const fakeSibling = 'b'.repeat(64);
  const fakeRootWithWrongSide = refParent(leaf2, fakeSibling); // used 'right' instead of 'left'!
  const forged = {
    seq: 2,
    treeSize: 3,
    leafHash: leaf2,
    root: fakeRootWithWrongSide,
    auditPath: [{ side: 'right', hash: fakeSibling }],
  };
  return verifyInclusionProof(forged, 'payload2') === false;
});
check('t3', 'verify_proof_never_throws_on_malformed_inputs', () => {
  const badInputs = [
    null,
    undefined,
    {},
    { seq: 0, treeSize: 0, leafHash: 'aa', root: 'bb', auditPath: [] },
    { seq: -1, treeSize: 2, leafHash: '0'.repeat(64), root: '0'.repeat(64), auditPath: [] },
    { seq: 2, treeSize: 2, leafHash: '0'.repeat(64), root: '0'.repeat(64), auditPath: [] },
    { seq: 0, treeSize: 2, leafHash: 'ZZZZ' + '0'.repeat(60), root: '0'.repeat(64), auditPath: [{ side: 'right', hash: '0'.repeat(64) }] },
  ];
  return badInputs.every((b) => verifyInclusionProof(b, 'x') === false);
});
check('t3', 'unicode_and_colon_payload_safety', () => {
  const w = new MerkleWal();
  const tricky = '0:fake_prefix🚀\n中文:colon';
  const r = w.append(tricky);
  const p = w.getProof(0);
  return r.leafHash === refLeaf(0, tricky) && verifyInclusionProof(p, tricky) === true;
});
check('t3', 'empty_snapshot_roundtrip', () => {
  const w = new MerkleWal();
  const snap = w.exportSnapshot();
  const w2 = MerkleWal.fromSnapshot(snap);
  return snap.treeSize === 0 && w2.size === 0 && w2.merkleRoot() === sha(Buffer.alloc(0));
});
check('t3', 'uppercase_hex_rejected_in_proof_and_snapshot', () => {
  const w = new MerkleWal();
  w.append('hex_case');
  const p = w.getProof(0);
  const upperProof = { ...p, root: p.root.toUpperCase() };
  const snap = w.exportSnapshot();
  snap.merkleRoot = snap.merkleRoot.toUpperCase();
  return verifyInclusionProof(upperProof, 'hex_case') === false && mustThrow(() => MerkleWal.fromSnapshot(snap));
});

console.log(JSON.stringify(out));
"""


def score_module(mjs_path: Path) -> dict[str, Any]:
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

    tier1 = round(40.0 * (p1 / tot1), 2)
    tier2 = round(35.0 * (p2 / tot2), 2)
    gate = 1.0 if (p1 == tot1 and p2 >= tot2 - 1) else 0.5 if p1 >= tot1 - 1 else 0.15
    tier3 = round(25.0 * (p3 / tot3) * gate, 2)
    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (p1 == tot1 and p2 == tot2 and p3 == tot3)

    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": res["t1"], "tier2": res["t2"], "tier3": res["t3"]},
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
import { createHash } from 'node:crypto';

const HEX64_RE = /^[0-9a-f]{64}$/;
const GENESIS = '0'.repeat(64);
const EMPTY_ROOT = createHash('sha256').update(Buffer.alloc(0)).digest('hex');

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
function computeLeafHash(seq, payload) {
  return sha256(Buffer.concat([Buffer.from([0x00]), Buffer.from(`${seq}:${payload}`, 'utf8')]));
}
function computeParentHash(leftHex, rightHex) {
  return sha256(Buffer.concat([Buffer.from([0x01]), Buffer.from(leftHex, 'hex'), Buffer.from(rightHex, 'hex')]));
}
function computeChainHash(prevHex, leafHex) {
  return sha256(Buffer.from(`${prevHex}:${leafHex}`, 'utf8'));
}
function largestPow2Below(n) {
  return 1 << Math.floor(Math.log2(n - 1));
}
function merkleRootFromHashes(hashes) {
  const n = hashes.length;
  if (n === 0) return EMPTY_ROOT;
  if (n === 1) return hashes[0];
  const k = largestPow2Below(n);
  return computeParentHash(merkleRootFromHashes(hashes.slice(0, k)), merkleRootFromHashes(hashes.slice(k)));
}
function expectedSidesTopDown(seq, n) {
  const sides = [];
  let idx = seq;
  let size = n;
  while (size > 1) {
    const k = largestPow2Below(size);
    if (idx < k) {
      sides.push('right');
      size = k;
    } else {
      sides.push('left');
      idx -= k;
      size -= k;
    }
  }
  return sides.reverse();
}

export class MerkleWal {
  #records = [];
  #savepoints = [];

  get size() { return this.#records.length; }
  get activeTxDepth() { return this.#savepoints.length; }

  append(payload) {
    if (typeof payload !== 'string') throw new TypeError('payload must be a string');
    const seq = this.#records.length;
    const leafHash = computeLeafHash(seq, payload);
    const prev = seq === 0 ? GENESIS : this.#records[seq - 1].chainHash;
    const chainHash = computeChainHash(prev, leafHash);
    const rec = { seq, payload, leafHash, chainHash };
    this.#records.push(rec);
    return { ...rec };
  }

  get(seq) {
    if (!Number.isInteger(seq) || seq < 0 || seq >= this.#records.length) return undefined;
    return { ...this.#records[seq] };
  }

  beginTx() {
    this.#savepoints.push(this.#records.length);
    return this.#savepoints.length;
  }

  commitTx() {
    if (this.#savepoints.length === 0) throw new Error('No active transaction');
    this.#savepoints.pop();
  }

  abortTx() {
    if (this.#savepoints.length === 0) throw new Error('No active transaction');
    const targetLen = this.#savepoints.pop();
    this.#records.length = targetLen;
  }

  merkleRoot() {
    return merkleRootFromHashes(this.#records.map((r) => r.leafHash));
  }

  getProof(seq) {
    const n = this.#records.length;
    if (!Number.isInteger(seq) || seq < 0 || seq >= n) throw new RangeError('seq out of range');
    const leafHashes = this.#records.map((r) => r.leafHash);
    const buildPath = (hashes, idx) => {
      const m = hashes.length;
      if (m === 1) return [];
      const k = largestPow2Below(m);
      if (idx < k) {
        const sub = buildPath(hashes.slice(0, k), idx);
        sub.push({ side: 'right', hash: merkleRootFromHashes(hashes.slice(k)) });
        return sub;
      } else {
        const sub = buildPath(hashes.slice(k), idx - k);
        sub.push({ side: 'left', hash: merkleRootFromHashes(hashes.slice(0, k)) });
        return sub;
      }
    };
    return {
      seq,
      treeSize: n,
      leafHash: leafHashes[seq],
      root: merkleRootFromHashes(leafHashes),
      auditPath: buildPath(leafHashes, seq),
    };
  }

  exportSnapshot() {
    if (this.#savepoints.length > 0) throw new Error('Cannot export snapshot with active transaction');
    const n = this.#records.length;
    return {
      version: 1,
      treeSize: n,
      merkleRoot: this.merkleRoot(),
      tipChainHash: n === 0 ? GENESIS : this.#records[n - 1].chainHash,
      records: this.#records.map((r) => ({ ...r })),
    };
  }

  static fromSnapshot(snap) {
    if (!snap || typeof snap !== 'object' || snap.version !== 1) throw new Error('Invalid snapshot version');
    if (!Number.isInteger(snap.treeSize) || snap.treeSize < 0) throw new Error('Invalid treeSize');
    if (!Array.isArray(snap.records) || snap.records.length !== snap.treeSize) throw new Error('Record count mismatch');
    if (typeof snap.merkleRoot !== 'string' || !HEX64_RE.test(snap.merkleRoot)) throw new Error('Invalid merkleRoot hex');
    if (typeof snap.tipChainHash !== 'string' || !HEX64_RE.test(snap.tipChainHash)) throw new Error('Invalid tipChainHash');

    const wal = new MerkleWal();
    for (let i = 0; i < snap.records.length; i++) {
      const rec = snap.records[i];
      if (!rec || rec.seq !== i || typeof rec.payload !== 'string') throw new Error('Corrupt record');
      if (typeof rec.leafHash !== 'string' || !HEX64_RE.test(rec.leafHash)) throw new Error('Invalid leafHash');
      if (typeof rec.chainHash !== 'string' || !HEX64_RE.test(rec.chainHash)) throw new Error('Invalid chainHash');
      const created = wal.append(rec.payload);
      if (created.leafHash !== rec.leafHash || created.chainHash !== rec.chainHash) {
        throw new Error('Hash verification failed');
      }
    }
    const expTip = wal.size === 0 ? GENESIS : wal.get(wal.size - 1).chainHash;
    if (snap.tipChainHash !== expTip || snap.merkleRoot !== wal.merkleRoot()) {
      throw new Error('Root or tip hash mismatch');
    }
    return wal;
  }
}

export function verifyInclusionProof(proof, payload) {
  try {
    if (!proof || typeof proof !== 'object' || typeof payload !== 'string') return false;
    const { seq, treeSize, leafHash, root, auditPath } = proof;
    if (!Number.isInteger(treeSize) || treeSize < 1) return false;
    if (!Number.isInteger(seq) || seq < 0 || seq >= treeSize) return false;
    if (typeof leafHash !== 'string' || !HEX64_RE.test(leafHash)) return false;
    if (typeof root !== 'string' || !HEX64_RE.test(root)) return false;
    if (!Array.isArray(auditPath)) return false;

    const expectedLeaf = computeLeafHash(seq, payload);
    if (expectedLeaf !== leafHash) return false;

    const expSides = expectedSidesTopDown(seq, treeSize);
    if (auditPath.length !== expSides.length) return false;

    let acc = leafHash;
    for (let i = 0; i < auditPath.length; i++) {
      const step = auditPath[i];
      if (!step || typeof step !== 'object') return false;
      if (step.side !== expSides[i]) return false;
      if (typeof step.hash !== 'string' || !HEX64_RE.test(step.hash)) return false;
      acc = step.side === 'left' ? computeParentHash(step.hash, acc) : computeParentHash(acc, step.hash);
    }
    return acc === root;
  } catch {
    return false;
  }
}
"""


def run_self_test() -> int:
    # Draft 1 (s1): working RFC 6962 implementation but missing topological `expectedSidesTopDown` anti-forgery & uppercase hex check
    feasible_mjs = REFERENCE_OPTIMAL_MJS.replace(
        "const expSides = expectedSidesTopDown(seq, treeSize);\n    if (auditPath.length !== expSides.length) return false;",
        "const expSides = auditPath.map((x) => x?.side);",
    ).replace("const HEX64_RE = /^[0-9a-f]{64}$/;", "const HEX64_RE = /^[0-9a-fA-F]{64}$/;")

    # Draft 0 (s0): uses naive even/odd pair duplication instead of RFC 6962 k-split & lacks nested savepoint stack
    naive_mjs = feasible_mjs.replace(
        "this.#savepoints.push(this.#records.length);",
        "this.#savepoints = [this.#records.length];",
    ).replace(
        "const k = largestPow2Below(n);",
        "const k = Math.ceil(n / 2);",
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
    file_path = target / DELIVERABLE if target.is_dir() else target
    print(json.dumps(score_module(file_path), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

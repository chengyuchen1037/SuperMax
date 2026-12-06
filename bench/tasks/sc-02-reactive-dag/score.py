#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: sc-02-reactive-dag
0 LLM tokens. Runs 22 hidden assertions testing expression precedence, ranges,
lazy IF short-circuiting, atomic batch cycle rollback, diamond glitch-freedom,
and equality cutoff propagation against `./reactive_sheet.mjs`.
"""
from __future__ import annotations
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

TASK_ID = "sc-02-reactive-dag"
DOMAIN = "spec_code"
DELIVERABLE = "reactive_sheet.mjs"

NODE_HARNESS = r"""
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const modUrl = pathToFileURL(process.argv[2]).href;
const out = { t1: [], t2: [], t3: [], passed: { t1: 0, t2: 0, t3: 0 }, totals: { t1: 8, t2: 7, t3: 7 }, chainMs: null };

function check(tier, name, fn) {
  try {
    if (fn() === true) out.passed[tier] += 1;
    else out[tier].push(name);
  } catch (e) {
    out[tier].push(`${name}(err:${e?.message ?? e})`);
  }
}
function mustThrowCycle(fn) {
  try { fn(); return false; } catch (e) {
    return /cycle/i.test(String(e?.name ?? '') + ' ' + String(e?.message ?? ''));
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
const { createSheet } = mod;

// ---- Tier 1 (8 checks -> 40 pts): Precedence, unary, ranges, functions, div0, basic validation ----
check('t1', 'default_zero_and_literals', () => {
  const s = createSheet();
  s.setLiteral('A1', 12.5);
  return s.getValue('B9') === 0 && s.getValue('A1') === 12.5;
});
check('t1', 'precedence_and_unary_minus', () => {
  const s = createSheet();
  s.setLiteral('A1', 4);
  s.setFormula('B1', '=-A1 + 3 * (2 + A1) - 10 / 2');
  return s.getValue('B1') === 9;
});
check('t1', 'comparisons_and_math_funcs', () => {
  const s = createSheet();
  s.setLiteral('A1', -7.456);
  s.setFormula('B1', '=ROUND(ABS(A1), 2)');
  s.setFormula('C1', '=(B1 >= 7.46) + (B1 != 0)');
  return s.getValue('B1') === 7.46 && s.getValue('C1') === 2;
});
check('t1', 'rectangular_range_sum_min_max_avg', () => {
  const s = createSheet();
  s.setLiteral('A1', 2); s.setLiteral('B1', 4);
  s.setLiteral('A2', 6); s.setLiteral('B2', 8);
  s.setFormula('C1', '=SUM(A1:B2) + MIN(B2:A1) + MAX(A1:B2) + AVG(A1:B2)');
  return s.getValue('C1') === (20 + 2 + 8 + 5);
});
check('t1', 'multi_letter_columns_Z1_to_AB2', () => {
  const s = createSheet();
  s.setLiteral('Z1', 5); s.setLiteral('AA1', 10); s.setLiteral('AB2', 15);
  s.setFormula('AC1', '=SUM(Z1:AB2)');
  return s.getValue('AC1') === 30;
});
check('t1', 'div_by_zero_error_propagation', () => {
  const s = createSheet();
  s.setLiteral('A1', 0);
  s.setFormula('B1', '=10 / A1');
  s.setFormula('C1', '=SUM(B1, 5)');
  return s.getValue('B1') === '#DIV/0!' && s.getValue('C1') === '#DIV/0!';
});
check('t1', 'invalid_cell_or_syntax_throws', () => {
  const s = createSheet();
  return mustThrow(() => s.setLiteral('A0', 1)) &&
         mustThrow(() => s.setLiteral('1A', 1)) &&
         mustThrow(() => s.setFormula('A1', '=1 + * 2'));
});
check('t1', 'overwrite_formula_with_literal_clears_deps', () => {
  const s = createSheet();
  s.setLiteral('A1', 5);
  s.setFormula('B1', '=A1 * 2');
  s.setLiteral('B1', 99);
  s.setFormula('A1', '=B1 + 1'); // Must NOT cycle because B1 is now a literal!
  return s.getValue('B1') === 99 && s.getValue('A1') === 100;
});

// ---- Tier 2 (7 checks -> 35 pts): Lazy IF short-circuiting, cycle detection, atomic batch rollback ----
check('t2', 'lazy_if_skips_div_zero_in_untaken_branch', () => {
  const s = createSheet();
  s.setLiteral('A1', 0);
  s.setFormula('B1', '=10 / A1'); // #DIV/0!
  s.setFormula('C1', '=IF(A1 != 0, B1, 42)');
  s.setFormula('D1', '=IF(A1 = 0, 99, 1 / 0)');
  return s.getValue('C1') === 42 && s.getValue('D1') === 99;
});
check('t2', 'lazy_if_propagates_condition_error', () => {
  const s = createSheet();
  s.setFormula('A1', '=1 / 0');
  s.setFormula('B1', '=IF(A1 > 0, 10, 20)');
  return s.getValue('B1') === '#DIV/0!';
});
check('t2', 'direct_and_indirect_cycle_rejected', () => {
  const s = createSheet();
  s.setFormula('B1', '=A1 + 1');
  s.setFormula('C1', '=B1 + 1');
  return mustThrowCycle(() => s.setFormula('D1', '=D1 + 1')) &&
         mustThrowCycle(() => s.setFormula('A1', '=C1 + 1')) &&
         s.getValue('A1') === 0 && s.getValue('C1') === 2;
});
check('t2', 'static_cycle_through_untaken_if_branch_and_range_rejected', () => {
  const s = createSheet();
  s.setLiteral('F1', 1);
  s.setFormula('B1', '=A1 + 1');
  return mustThrowCycle(() => s.setFormula('A1', '=IF(F1 = 1, 10, B1)')) &&
         mustThrowCycle(() => s.setFormula('A1', '=SUM(B1:C2)'));
});
check('t2', 'atomic_batch_rollback_on_cycle', () => {
  const s = createSheet();
  s.setLiteral('A1', 10);
  s.setFormula('B1', '=A1 * 2');
  const events = [];
  s.subscribe('B1', (n, o) => events.push([n, o]));
  s.resetStats();

  const threw = mustThrowCycle(() => {
    s.batch((tx) => {
      tx.setLiteral('A1', 50);
      tx.setFormula('C1', '=B1 + 5');
      tx.setFormula('A1', '=C1 + 1'); // introduces cycle A1 <- C1 <- B1 <- A1!
    });
  });
  return threw &&
         s.getValue('A1') === 10 &&
         s.getValue('B1') === 20 &&
         s.getValue('C1') === 0 &&
         events.length === 0 &&
         s.getStats().recomputeCount === 0;
});
check('t2', 'atomic_batch_rollback_on_syntax_error', () => {
  const s = createSheet();
  s.setLiteral('A1', 7);
  const threw = mustThrow(() => {
    s.batch((tx) => {
      tx.setLiteral('A1', 99);
      tx.setFormula('B1', '=UNKNOWN_FN(A1)');
    });
  });
  return threw && s.getValue('A1') === 7 && s.getValue('B1') === 0;
});
check('t2', 'dynamic_if_branch_switch_updates_correctly', () => {
  const s = createSheet();
  s.setLiteral('A1', 0);
  s.setLiteral('B1', 10);
  s.setLiteral('C1', 25);
  s.setFormula('D1', '=IF(A1, B1, C1)');
  const v0 = s.getValue('D1');
  s.setLiteral('C1', 30);
  const v1 = s.getValue('D1');
  s.setLiteral('A1', 1);
  const v2 = s.getValue('D1');
  return v0 === 25 && v1 === 30 && v2 === 10;
});

// ---- Tier 3 (7 checks -> 25 pts): Glitch-freedom, single batch notify, equality cutoff, unsubscribe, 200-chain ----
check('t3', 'diamond_single_recompute_and_zero_glitch', () => {
  const s = createSheet();
  s.setLiteral('A1', 1);
  s.setFormula('B1', '=A1 * 2');
  s.setFormula('C1', '=A1 * 3');
  s.setFormula('D1', '=B1 + C1');
  const seen = [];
  s.subscribe('D1', (n, o) => seen.push([n, o]));
  s.resetStats();
  s.setLiteral('A1', 10);
  return s.getValue('D1') === 50 &&
         s.getStats().recomputeCount === 3 &&
         seen.length === 1 &&
         seen[0][0] === 50 && seen[0][1] === 5;
});
check('t3', 'deep_asymmetric_dag_topological_order', () => {
  // A1 -> B1 -> C1 -> D1, and A1 -> E1, F1 = D1 + E1 (lengths 4 vs 2)
  const s = createSheet();
  s.setLiteral('A1', 2);
  s.setFormula('B1', '=A1 + 1');
  s.setFormula('C1', '=B1 + 1');
  s.setFormula('D1', '=C1 + 1');
  s.setFormula('E1', '=A1 * 10');
  s.setFormula('F1', '=D1 + E1');
  const seen = [];
  s.subscribe('F1', (n) => seen.push(n));
  s.resetStats();
  s.setLiteral('A1', 5);
  return s.getValue('F1') === 58 && s.getStats().recomputeCount === 5 && seen.length === 1 && seen[0] === 58;
});
check('t3', 'equality_cutoff_prunes_downstream_recompute', () => {
  const s = createSheet();
  s.setLiteral('A1', 20);
  s.setFormula('B1', '=MIN(A1, 10)'); // stays 10 when A1 goes 20 -> 30!
  s.setFormula('C1', '=B1 * 5');
  s.setFormula('D1', '=C1 + 1');
  const cEvents = [];
  s.subscribe('C1', (n) => cEvents.push(n));
  s.resetStats();
  s.setLiteral('A1', 30);
  // B1 recomputes once (10 === 10), C1 and D1 MUST cutoff (0 recomputes)!
  return s.getValue('D1') === 51 && s.getStats().recomputeCount === 1 && cEvents.length === 0;
});
check('t3', 'partial_cutoff_with_second_changed_parent', () => {
  // B1 = MIN(A1, 10) (unchanged), E1 = A1 * 2 (changed!), C1 = B1 + E1 (MUST recompute once!)
  const s = createSheet();
  s.setLiteral('A1', 20);
  s.setFormula('B1', '=MIN(A1, 10)');
  s.setFormula('E1', '=A1 * 2');
  s.setFormula('C1', '=B1 + E1');
  s.resetStats();
  s.setLiteral('A1', 30);
  return s.getValue('C1') === 70 && s.getStats().recomputeCount === 3;
});
check('t3', 'batch_coalesces_multiple_mutations_to_single_pass', () => {
  const s = createSheet();
  s.setLiteral('A1', 1); s.setLiteral('B1', 2);
  s.setFormula('C1', '=A1 + B1');
  const seen = [];
  s.subscribe('C1', (n, o) => seen.push([n, o]));
  s.resetStats();
  s.batch((tx) => {
    tx.setLiteral('A1', 10);
    tx.setLiteral('B1', 20);
    tx.setLiteral('A1', 15);
  });
  return s.getValue('C1') === 35 && s.getStats().recomputeCount === 1 && seen.length === 1 && seen[0][0] === 35 && seen[0][1] === 3;
});
check('t3', 'batch_net_zero_change_emits_no_subscriber_event', () => {
  const s = createSheet();
  s.setLiteral('A1', 5);
  s.setFormula('B1', '=A1 * 2');
  const seen = [];
  const unsub = s.subscribe('B1', (n) => seen.push(n));
  s.batch((tx) => {
    tx.setLiteral('A1', 99);
    tx.setLiteral('A1', 5);
  });
  const okZero = seen.length === 0;
  unsub();
  s.setLiteral('A1', 8);
  return okZero && seen.length === 0 && s.getValue('B1') === 16;
});
check('t3', 'chain_200_nodes_fast_propagation', () => {
  const s = createSheet();
  const t0 = performance.now();
  s.setLiteral('A1', 1);
  for (let i = 2; i <= 200; i++) s.setFormula(`A${i}`, `=A${i - 1} + 1`);
  s.resetStats();
  s.setLiteral('A1', 10);
  const dt = performance.now() - t0;
  out.chainMs = Math.round(dt * 100) / 100;
  return dt < 120 && s.getValue('A200') === 209 && s.getStats().recomputeCount === 199;
});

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
        "metrics": {"passed_counts": res["passed"], "chain_ms": res.get("chainMs")},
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
const CELL_RE = /^([A-Z]+)([1-9][0-9]*)$/;
const FUNCS = new Set(['SUM', 'MIN', 'MAX', 'AVG', 'ABS', 'ROUND', 'IF']);

function validateCell(id) {
  if (typeof id !== 'string' || !CELL_RE.test(id)) throw new Error('Invalid cell ID: ' + id);
}
function colToNum(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n;
}
function numToCol(n) {
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function expandRange(a, b) {
  const ma = a.match(CELL_RE), mb = b.match(CELL_RE);
  if (!ma || !mb) throw new Error('Invalid range');
  const c1 = Math.min(colToNum(ma[1]), colToNum(mb[1]));
  const c2 = Math.max(colToNum(ma[1]), colToNum(mb[1]));
  const r1 = Math.min(Number(ma[2]), Number(mb[2]));
  const r2 = Math.max(Number(ma[2]), Number(mb[2]));
  const cells = [];
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) cells.push(numToCol(c) + r);
  return cells;
}

function tokenize(src) {
  const s = src.startsWith('=') ? src.slice(1) : src;
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if ('+-*/,()'.includes(ch)) { toks.push({ t: ch }); i++; continue; }
    if (ch === ':') { toks.push({ t: ':' }); i++; continue; }
    if (s.startsWith('!=', i) || s.startsWith('<=', i) || s.startsWith('>=', i)) {
      toks.push({ t: 'cmp', v: s.slice(i, i + 2) }); i += 2; continue;
    }
    if ('=<>'.includes(ch)) { toks.push({ t: 'cmp', v: ch }); i++; continue; }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] ?? ''))) {
      const m = s.slice(i).match(/^\d+(?:\.\d+)?/);
      if (!m) throw new Error('Bad number');
      toks.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = s.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      toks.push({ t: 'id', v: m[0].toUpperCase() }); i += m[0].length; continue;
    }
    throw new Error('Unexpected char: ' + ch);
  }
  return toks;
}

function parseFormula(expr) {
  if (typeof expr !== 'string' || !expr.trim()) throw new Error('Empty formula');
  const toks = tokenize(expr.trim());
  if (!toks.length) throw new Error('Empty expression');
  let p = 0;
  const deps = new Set();
  const peek = () => toks[p];
  const eat = (t) => { if (toks[p]?.t !== t) throw new Error('Expected ' + t); return toks[p++]; };

  function parseCmp() {
    let left = parseAdd();
    while (peek()?.t === 'cmp') {
      const op = toks[p++].v;
      const right = parseAdd();
      left = { k: 'bin', op, l: left, r: right };
    }
    return left;
  }
  function parseAdd() {
    let left = parseMul();
    while (peek()?.t === '+' || peek()?.t === '-') {
      const op = toks[p++].t;
      left = { k: 'bin', op, l: left, r: parseMul() };
    }
    return left;
  }
  function parseMul() {
    let left = parseUnary();
    while (peek()?.t === '*' || peek()?.t === '/') {
      const op = toks[p++].t;
      left = { k: 'bin', op, l: left, r: parseUnary() };
    }
    return left;
  }
  function parseUnary() {
    if (peek()?.t === '+' || peek()?.t === '-') {
      const op = toks[p++].t;
      return { k: 'un', op, x: parseUnary() };
    }
    return parsePrimary();
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('Unexpected EOF');
    if (tk.t === 'num') { p++; return { k: 'num', v: tk.v }; }
    if (tk.t === '(') { p++; const e = parseCmp(); eat(')'); return e; }
    if (tk.t === 'id') {
      p++;
      if (peek()?.t === '(') {
        p++;
        if (!FUNCS.has(tk.v)) throw new Error('Unknown function: ' + tk.v);
        const args = [];
        if (peek()?.t !== ')') {
          while (true) {
            if (peek()?.t === 'id' && toks[p + 1]?.t === ':') {
              const a = toks[p++].v; eat(':');
              const bTok = eat('id');
              const cells = expandRange(a, bTok.v);
              cells.forEach((c) => deps.add(c));
              args.push({ k: 'range', cells });
            } else {
              args.push(parseCmp());
            }
            if (peek()?.t === ',') { p++; continue; }
            break;
          }
        }
        eat(')');
        if (tk.v === 'IF' && args.length !== 3) throw new Error('IF requires 3 args');
        if (args.length === 0) throw new Error('Empty function args');
        if (args.some((a) => a.k === 'range') && !['SUM', 'MIN', 'MAX', 'AVG'].includes(tk.v)) {
          throw new Error('Range only allowed in aggregate functions');
        }
        return { k: 'fn', name: tk.v, args };
      }
      validateCell(tk.v);
      deps.add(tk.v);
      return { k: 'cell', id: tk.v };
    }
    throw new Error('Syntax error near ' + JSON.stringify(tk));
  }

  const ast = parseCmp();
  if (p !== toks.length) throw new Error('Trailing tokens');
  return { ast, deps };
}

const isErr = (v) => typeof v === 'string' && v.startsWith('#');

function evalAst(node, getVal) {
  if (node.k === 'num') return node.v;
  if (node.k === 'cell') return getVal(node.id);
  if (node.k === 'un') {
    const v = evalAst(node.x, getVal);
    if (isErr(v)) return v;
    return node.op === '-' ? -v : +v;
  }
  if (node.k === 'bin') {
    const l = evalAst(node.l, getVal);
    if (isErr(l)) return l;
    const r = evalAst(node.r, getVal);
    if (isErr(r)) return r;
    switch (node.op) {
      case '+': return l + r;
      case '-': return l - r;
      case '*': return l * r;
      case '/': return r === 0 ? '#DIV/0!' : l / r;
      case '=': return l === r ? 1 : 0;
      case '!=': return l !== r ? 1 : 0;
      case '<': return l < r ? 1 : 0;
      case '<=': return l <= r ? 1 : 0;
      case '>': return l > r ? 1 : 0;
      case '>=': return l >= r ? 1 : 0;
    }
  }
  if (node.k === 'fn') {
    if (node.name === 'IF') {
      const c = evalAst(node.args[0], getVal);
      if (isErr(c)) return c;
      return c !== 0 ? evalAst(node.args[1], getVal) : evalAst(node.args[2], getVal);
    }
    const vals = [];
    for (const a of node.args) {
      if (a.k === 'range') {
        for (const cid of a.cells) {
          const v = getVal(cid);
          if (isErr(v)) return v;
          vals.push(v);
        }
      } else {
        const v = evalAst(a, getVal);
        if (isErr(v)) return v;
        vals.push(v);
      }
    }
    if (node.name === 'SUM') return vals.reduce((x, y) => x + y, 0);
    if (node.name === 'MIN') return Math.min(...vals);
    if (node.name === 'MAX') return Math.max(...vals);
    if (node.name === 'AVG') return vals.reduce((x, y) => x + y, 0) / vals.length;
    if (node.name === 'ABS') { if (vals.length !== 1) return '#VAL!'; return Math.abs(vals[0]); }
    if (node.name === 'ROUND') {
      const d = vals.length > 1 ? vals[1] : 0;
      const f = 10 ** d;
      return Math.round(vals[0] * f) / f;
    }
  }
  return '#VAL!';
}

export function createSheet() {
  let literals = new Map();
  let formulas = new Map(); // cell -> { expr, ast, deps: Set }
  let values = new Map();
  const subs = new Map(); // cell -> Set<fn>
  let recomputeCount = 0;
  let inBatch = false;
  let batchTouched = null;

  const readVal = (c) => (values.has(c) ? values.get(c) : 0);

  function assertAcyclic(changedCell, newDeps) {
    // Check if changedCell is reachable from any dep in newDeps
    const stack = [...newDeps];
    const visited = new Set();
    while (stack.length) {
      const cur = stack.pop();
      if (cur === changedCell) {
        const err = new Error('Cycle detected involving ' + changedCell);
        err.name = 'CycleError';
        throw err;
      }
      if (visited.has(cur)) continue;
      visited.add(cur);
      const f = formulas.get(cur);
      if (f) for (const d of f.deps) stack.push(d);
    }
  }

  function propagate(seedCells, preSnapshotValues) {
    // Build reverse adjacency for reachable formula nodes
    const rev = new Map();
    for (const [fCell, info] of formulas.entries()) {
      for (const d of info.deps) {
        let s = rev.get(d);
        if (!s) rev.set(d, (s = new Set()));
        s.add(fCell);
      }
    }
    // Collect reachable downstream formula cells from seedCells
    const reachable = new Set();
    const q = [...seedCells];
    for (const sc of seedCells) if (formulas.has(sc)) reachable.add(sc);
    while (q.length) {
      const u = q.pop();
      const ch = rev.get(u);
      if (!ch) continue;
      for (const v of ch) {
        if (!reachable.has(v)) { reachable.add(v); q.push(v); }
      }
    }
    // Compute in-degrees inside reachable subgraph
    const indeg = new Map();
    for (const v of reachable) {
      let deg = 0;
      for (const d of formulas.get(v).deps) if (reachable.has(d)) deg++;
      indeg.set(v, deg);
    }
    const ready = [];
    for (const [v, deg] of indeg.entries()) if (deg === 0) ready.push(v);

    // Track which cells actually changed value or were newly assigned a formula
    const actuallyChanged = new Set();
    for (const sc of seedCells) {
      if (!formulas.has(sc)) {
        if (!Object.is(readVal(sc), preSnapshotValues.get(sc) ?? 0)) actuallyChanged.add(sc);
      }
    }

    let head = 0;
    while (head < ready.length) {
      const cell = ready[head++];
      const info = formulas.get(cell);
      const mustEval = seedCells.has(cell) || [...info.deps].some((d) => actuallyChanged.has(d));
      if (mustEval) {
        const prev = readVal(cell);
        recomputeCount += 1;
        const next = evalAst(info.ast, readVal);
        values.set(cell, next);
        if (!Object.is(next, prev)) actuallyChanged.add(cell);
      }
      const ch = rev.get(cell);
      if (ch) {
        for (const v of ch) {
          if (!reachable.has(v)) continue;
          const nd = indeg.get(v) - 1;
          indeg.set(v, nd);
          if (nd === 0) ready.push(v);
        }
      }
    }

    // Notify subscribers whose committed value differs from preSnapshotValues
    for (const [cell, listeners] of subs.entries()) {
      const oldV = preSnapshotValues.has(cell) ? preSnapshotValues.get(cell) : 0;
      const newV = readVal(cell);
      if (!Object.is(newV, oldV)) {
        for (const fn of [...listeners]) fn(newV, oldV);
      }
    }
  }

  function snapshotPreValues(extraCells) {
    const snap = new Map(values);
    for (const c of subs.keys()) if (!snap.has(c)) snap.set(c, 0);
    for (const c of extraCells) if (!snap.has(c)) snap.set(c, 0);
    return snap;
  }

  const api = {
    setLiteral(cell, value) {
      validateCell(cell);
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid literal');
      if (inBatch) {
        formulas.delete(cell);
        literals.set(cell, value);
        values.set(cell, value);
        batchTouched.add(cell);
        return;
      }
      const pre = snapshotPreValues([cell]);
      formulas.delete(cell);
      literals.set(cell, value);
      values.set(cell, value);
      propagate(new Set([cell]), pre);
    },
    setFormula(cell, expr) {
      validateCell(cell);
      const parsed = parseFormula(expr);
      assertAcyclic(cell, parsed.deps);
      if (inBatch) {
        literals.delete(cell);
        formulas.set(cell, { expr, ...parsed });
        batchTouched.add(cell);
        return;
      }
      const pre = snapshotPreValues([cell]);
      literals.delete(cell);
      formulas.set(cell, { expr, ...parsed });
      propagate(new Set([cell]), pre);
    },
    batch(fn) {
      if (inBatch) { fn(api); return; }
      const savedLiterals = new Map(literals);
      const savedFormulas = new Map(formulas);
      const savedValues = new Map(values);
      const savedRecompute = recomputeCount;
      const pre = snapshotPreValues([]);
      inBatch = true;
      batchTouched = new Set();
      try {
        fn(api);
        inBatch = false;
        const touched = batchTouched;
        batchTouched = null;
        propagate(touched, pre);
      } catch (e) {
        inBatch = false;
        batchTouched = null;
        literals = savedLiterals;
        formulas = savedFormulas;
        values = savedValues;
        recomputeCount = savedRecompute;
        throw e;
      }
    },
    getValue(cell) {
      validateCell(cell);
      return readVal(cell);
    },
    subscribe(cell, listener) {
      validateCell(cell);
      let s = subs.get(cell);
      if (!s) subs.set(cell, (s = new Set()));
      s.add(listener);
      return () => { s.delete(listener); };
    },
    getStats() { return { recomputeCount }; },
    resetStats() { recomputeCount = 0; },
  };
  return api;
}
"""


def run_self_test() -> int:
    # Archetype 0: Eager IF evaluation + no batch rollback + naive DFS recomputation without topo/cutoff
    naive_js = REFERENCE_SOLUTION.replace(
        "if (node.name === 'IF') {\n      const c = evalAst(node.args[0], getVal);\n      if (isErr(c)) return c;\n      return c !== 0 ? evalAst(node.args[1], getVal) : evalAst(node.args[2], getVal);\n    }",
        "if (node.name === 'IF') { const a0 = evalAst(node.args[0], getVal), a1 = evalAst(node.args[1], getVal), a2 = evalAst(node.args[2], getVal); if (isErr(a0)) return a0; if (isErr(a1)) return a1; if (isErr(a2)) return a2; return a0 !== 0 ? a1 : a2; }"
    ).replace(
        "literals = savedLiterals;\n        formulas = savedFormulas;\n        values = savedValues;\n        recomputeCount = savedRecompute;",
        "/* forgot rollback */"
    ).replace(
        "const mustEval = seedCells.has(cell) || [...info.deps].some((d) => actuallyChanged.has(d));",
        "const mustEval = true;"
    )

    # Archetype 1: Correct Tier 1 + Tier 2 (lazy IF + atomic batch rollback), but no equality cutoff
    subopt_js = REFERENCE_SOLUTION.replace(
        "const mustEval = seedCells.has(cell) || [...info.deps].some((d) => actuallyChanged.has(d));",
        "const mustEval = true;"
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
    assert 40.0 <= s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
    print(json.dumps({
        "task_id": TASK_ID,
        "self_test": "PASS",
        "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]],
        "chain_ms": s2["metrics"]["chain_ms"],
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

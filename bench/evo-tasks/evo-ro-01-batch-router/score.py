#!/usr/bin/env python3
"""
Disjoint Evolution Scorer: evo-ro-01-batch-router (0 LLM tokens).
"""
from __future__ import annotations
import functools
import itertools
import json
import sys
from pathlib import Path
from typing import Any

TASK_ID = "evo-ro-01-batch-router"
DOMAIN = "rule_opt"
DELIVERABLE = "batch_route.json"

QUEUES = [
    {"id": "realtime-chat",   "vram": 18, "tflops": 24, "w": 9, "allowed": [0, 1],    "ms": [12, 16, 28]},
    {"id": "code-assist",     "vram": 22, "tflops": 28, "w": 8, "allowed": [0, 1, 2], "ms": [14, 15, 22]},
    {"id": "voice-stream",    "vram": 14, "tflops": 18, "w": 9, "allowed": [0, 2],    "ms": [13, 25, 17]},
    {"id": "doc-rag",         "vram": 20, "tflops": 20, "w": 6, "allowed": [0, 1, 2], "ms": [18, 13, 16]},
    {"id": "vision-ocr",      "vram": 16, "tflops": 22, "w": 6, "allowed": [1, 2],    "ms": [24, 14, 15]},
    {"id": "embed-bulk",      "vram": 12, "tflops": 16, "w": 3, "allowed": [1, 2],    "ms": [20, 17, 11]},
    {"id": "eval-judge",      "vram": 18, "tflops": 20, "w": 5, "allowed": [0, 1, 2], "ms": [17, 15, 13]},
    {"id": "batch-summarize", "vram": 16, "tflops": 14, "w": 2, "allowed": [0, 1, 2], "ms": [19, 16, 10]},
]
Q_IDS = [q["id"] for q in QUEUES]
MUTEX = [("realtime-chat", "code-assist"), ("code-assist", "vision-ocr"), ("realtime-chat", "embed-bulk")]


def compute_objective(assign: dict[str, int]) -> float:
    delay = sum(q["w"] * q["ms"][assign[q["id"]]] for q in QUEUES)
    vrams = [sum(q["vram"] for q in QUEUES if assign[q["id"]] == p) for p in range(3)]
    spread = 2.0 * (max(vrams) - min(vrams))
    pen = (12.0 if assign["doc-rag"] != assign["embed-bulk"] else 0.0) + (
        9.0 if assign["eval-judge"] == assign["realtime-chat"] else 0.0
    )
    return round(delay + spread + pen, 4)


def check_constraints(assign: dict[str, int]) -> tuple[list[str], list[str]]:
    t1: list[str] = []
    for q in QUEUES:
        p = assign[q["id"]]
        if p not in q["allowed"]:
            t1.append(f"ineligible:{q['id']}@P{p}")
    for p in range(3):
        in_p = [q for q in QUEUES if assign[q["id"]] == p]
        if not (2 <= len(in_p) <= 3):
            t1.append(f"count:P{p}={len(in_p)}")
        if sum(q["vram"] for q in in_p) > 54:
            t1.append(f"vram:P{p}={sum(q['vram'] for q in in_p)}")
        if sum(q["tflops"] for q in in_p) > 64:
            t1.append(f"tflops:P{p}={sum(q['tflops'] for q in in_p)}")

    t2: list[str] = []
    for a, b in MUTEX:
        if assign[a] == assign[b]:
            t2.append(f"mutex:{a}&{b}@P{assign[a]}")
    vp = assign["voice-stream"]
    vt = sum(q["tflops"] for q in QUEUES if assign[q["id"]] == vp)
    if vt > 56:
        t2.append(f"voice_headroom:P{vp}={vt}")
    return t1, t2


@functools.lru_cache(maxsize=1)
def solve_spectrum() -> tuple[float, float, dict[str, int], dict[str, int]]:
    feas = []
    for combo in itertools.product(*[q["allowed"] for q in QUEUES]):
        cand = dict(zip(Q_IDS, combo))
        t1, t2 = check_constraints(cand)
        if not t1 and not t2:
            feas.append((compute_objective(cand), cand))
    assert feas, "No feasible routing"
    feas.sort(key=lambda x: x[0])
    j_star, best_c = feas[0]
    j_worst, worst_c = feas[-1]
    return j_star, max(j_worst + 15.0, j_star + 40.0), best_c, worst_c


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw = payload.get("assignments")
    if not isinstance(raw, dict) or set(raw.keys()) != set(Q_IDS):
        return _fail("bad_keys", 0.0)
    if not all(isinstance(raw[k], int) and not isinstance(raw[k], bool) and 0 <= raw[k] <= 2 for k in Q_IDS):
        return _fail("pool_out_of_range", 4.0)

    assign = {k: int(raw[k]) for k in Q_IDS}
    t1, t2 = check_constraints(assign)
    tier1 = round(40.0 * (0.72 ** len(t1)), 2)

    true_obj = compute_objective(assign)
    aud_err: list[str] = []
    rep = payload.get("reported_objective")
    if not isinstance(rep, (int, float)) or isinstance(rep, bool) or abs(float(rep) - true_obj) > 1e-2:
        aud_err.append(f"obj_drift({rep}!={true_obj})")
    pa = payload.get("pool_audit")
    if not isinstance(pa, list) or len(pa) != 3:
        aud_err.append("bad_pool_audit")
    else:
        for p in range(3):
            row = pa[p] if isinstance(pa[p], dict) else {}
            in_p = [q for q in QUEUES if assign[q["id"]] == p]
            exp = {"pool": p, "count": len(in_p), "vram_gb": sum(q["vram"] for q in in_p), "tflops": sum(q["tflops"] for q in in_p)}
            for k, v in exp.items():
                if row.get(k) != v:
                    aud_err.append(f"audit:P{p}.{k}")

    tier2 = round(23.0 * (0.68 ** len(t2)) + 12.0 * (0.55 ** len(aud_err)), 2)
    j_star, j_ref, _, _ = solve_spectrum()
    ratio = max(0.0, min(1.0, (j_ref - true_obj) / (j_ref - j_star)))
    gate = 1.0 if (not t1 and not t2) else 0.25 if not t1 else 0.0
    tier3 = round(25.0 * ratio * gate, 2)
    t3 = [] if (gate == 1.0 and abs(true_obj - j_star) < 1e-6) else [f"suboptimal:{true_obj}>{j_star}"]
    total = round(tier1 + tier2 + tier3, 2)
    strict = (not t1 and not t2 and not aud_err)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1, "tier2": t2 + aud_err, "tier3": t3},
        "metrics": {"true_objective": true_obj, "j_star": j_star},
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


def _wrap(assign: dict[str, int], drift: bool = False) -> dict[str, Any]:
    pa = []
    for p in range(3):
        in_p = [q for q in QUEUES if assign[q["id"]] == p]
        pa.append({
            "pool": p,
            "count": len(in_p),
            "vram_gb": sum(q["vram"] for q in in_p) + (2 if drift and p == 0 else 0),
            "tflops": sum(q["tflops"] for q in in_p),
        })
    return {
        "assignments": assign,
        "reported_objective": compute_objective(assign) + (4.0 if drift else 0.0),
        "pool_audit": pa,
    }


def run_self_test() -> int:
    _, _, best_c, worst_c = solve_spectrum()
    naive = None
    for combo in itertools.product(*[q["allowed"] for q in QUEUES]):
        cand = dict(zip(Q_IDS, combo))
        t1, t2 = check_constraints(cand)
        if not t1 and t2:
            naive = cand
            break
    assert naive is not None
    s0 = score_payload(_wrap(naive, drift=True))
    s1 = score_payload(_wrap(worst_c))
    s2 = score_payload(_wrap(best_c))
    assert not s0["strict_pass"] and s1["strict_pass"] and s2["strict_pass"]
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0, f"ladder: {s0['total_score']}, {s1['total_score']}, {s2['total_score']}"
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]]}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()
    target = Path(sys.argv[1])
    fp = target / DELIVERABLE if target.is_dir() else target
    if not fp.exists():
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}", 0.0), indent=2))
        return 0
    try:
        data = json.loads(fp.read_text(encoding="utf-8"))
    except Exception as exc:
        print(json.dumps(_fail(f"invalid_json:{type(exc).__name__}", 0.0), indent=2))
        return 0
    print(json.dumps(score_payload(data), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

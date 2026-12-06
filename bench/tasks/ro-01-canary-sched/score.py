#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-01-canary-sched
0 LLM tokens. Evaluates `./release_plan.json` against the proven global optimum J* = 89.0.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import itertools
import json
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ro-01-canary-sched"
DOMAIN = "rule_opt"
DELIVERABLE = "release_plan.json"

SERVICES = [
    {"id": "auth-core",      "cpu": 4, "mem": 8,  "risk": 9, "deadline": 1, "delay_weight": 7},
    {"id": "edge-gateway",   "cpu": 3, "mem": 6,  "risk": 7, "deadline": 2, "delay_weight": 6},
    {"id": "token-signer",   "cpu": 2, "mem": 4,  "risk": 8, "deadline": 1, "delay_weight": 5},
    {"id": "ledger-db",      "cpu": 5, "mem": 12, "risk": 9, "deadline": 2, "delay_weight": 8},
    {"id": "billing-worker", "cpu": 4, "mem": 8,  "risk": 6, "deadline": 3, "delay_weight": 5},
    {"id": "quota-engine",   "cpu": 3, "mem": 6,  "risk": 5, "deadline": 2, "delay_weight": 4},
    {"id": "audit-sink",     "cpu": 2, "mem": 6,  "risk": 4, "deadline": 3, "delay_weight": 3},
    {"id": "search-indexer", "cpu": 4, "mem": 10, "risk": 5, "deadline": 3, "delay_weight": 4},
    {"id": "notif-dispatch", "cpu": 2, "mem": 4,  "risk": 3, "deadline": 3, "delay_weight": 2},
    {"id": "metrics-agg",    "cpu": 3, "mem": 6,  "risk": 4, "deadline": 3, "delay_weight": 3},
]
SVC_IDS = [s["id"] for s in SERVICES]

MAX_CPU, MAX_MEM, MAX_COUNT = 11, 24, 3
DAG_EDGES = [
    ("auth-core", "token-signer", 0),
    ("token-signer", "edge-gateway", 1),
    ("ledger-db", "billing-worker", 1),
    ("auth-core", "quota-engine", 1),
    ("quota-engine", "billing-worker", 0),
    ("ledger-db", "audit-sink", 1),
    ("edge-gateway", "notif-dispatch", 1),
]
MUTEX_PAIRS = [
    ("auth-core", "ledger-db"),
    ("edge-gateway", "ledger-db"),
    ("billing-worker", "search-indexer"),
    ("token-signer", "quota-engine"),
]
MAX_WIN_RISK = 19
COOLDOWN_TRIGGER, COOLDOWN_NEXT_CAP = 17, 14

# Proven via exhaustive search across all 110,592 deadline-valid assignments:
# 520 pass Tier-1, 11 pass Tier-1 + Tier-2, with J* = 89.0 and J_worst_feasible = 99.0.
J_STAR = 89.0
J_REF_WORST = 104.0


def compute_objective(assign: dict[str, int]) -> float:
    delay_cost = sum(s["delay_weight"] * assign[s["id"]] for s in SERVICES)
    win_cpus = [sum(s["cpu"] for s in SERVICES if assign[s["id"]] == w) for w in range(4)]
    imbalance_cost = 2.0 * (max(win_cpus) - min(win_cpus))
    fragility = sum(4.0 for u, v, gap in DAG_EDGES if gap == 0 and assign[u] == assign[v])
    fragility += sum(3.0 for s in SERVICES if assign[s["id"]] == s["deadline"])
    return round(delay_cost + imbalance_cost + fragility, 4)


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw_assign = payload.get("assignments")
    if not isinstance(raw_assign, dict) or set(raw_assign.keys()) != set(SVC_IDS):
        return _fail("missing_or_extra_service_keys", 0.0)
    if not all(isinstance(raw_assign[k], int) and not isinstance(raw_assign[k], bool) and 0 <= raw_assign[k] <= 3 for k in SVC_IDS):
        return _fail("window_index_out_of_range", 4.0)

    assign = {k: int(raw_assign[k]) for k in SVC_IDS}

    # Tier 1 (40 pts): Deadlines + CPU/Mem/MaxCount caps + DAG order
    t1_failed: list[str] = []
    for s in SERVICES:
        if assign[s["id"]] > s["deadline"]:
            t1_failed.append(f"deadline:{s['id']}@{assign[s['id']]}>{s['deadline']}")
    for w in range(4):
        in_w = [s for s in SERVICES if assign[s["id"]] == w]
        if len(in_w) > MAX_COUNT:
            t1_failed.append(f"max_count:W{w}={len(in_w)}")
        if sum(s["cpu"] for s in in_w) > MAX_CPU:
            t1_failed.append(f"cpu_cap:W{w}={sum(s['cpu'] for s in in_w)}")
        if sum(s["mem"] for s in in_w) > MAX_MEM:
            t1_failed.append(f"mem_cap:W{w}={sum(s['mem'] for s in in_w)}")
    for u, v, gap in DAG_EDGES:
        if assign[v] < assign[u] + gap:
            t1_failed.append(f"dag:{u}->{v}")

    tier1 = round(40.0 * (0.72 ** len(t1_failed)), 2)

    # Tier 2 (35 pts): Mutex + RiskCap + Cooldown + MinCount (23 pts) & Self-Audit Consistency (12 pts)
    t2_coupled_failed: list[str] = []
    for a, b in MUTEX_PAIRS:
        if assign[a] == assign[b]:
            t2_coupled_failed.append(f"mutex:{a}&{b}@W{assign[a]}")
    win_risks = [sum(s["risk"] for s in SERVICES if assign[s["id"]] == w) for w in range(4)]
    for w, r in enumerate(win_risks):
        if r > MAX_WIN_RISK:
            t2_coupled_failed.append(f"risk_cap:W{w}={r}")
    for w in range(3):
        if win_risks[w] >= COOLDOWN_TRIGGER and win_risks[w + 1] > COOLDOWN_NEXT_CAP:
            t2_coupled_failed.append(f"cooldown:W{w}({win_risks[w]})->W{w+1}({win_risks[w+1]})")
    for w in range(4):
        cnt = sum(1 for s in SERVICES if assign[s["id"]] == w)
        if cnt < 2:
            t2_coupled_failed.append(f"min_count:W{w}={cnt}")

    true_obj = compute_objective(assign)
    audit_failed: list[str] = []
    rep_obj = payload.get("reported_objective")
    if not isinstance(rep_obj, (int, float)) or isinstance(rep_obj, bool) or abs(float(rep_obj) - true_obj) > 1e-2:
        audit_failed.append(f"objective_drift(reported={rep_obj},true={true_obj})")

    win_audit = payload.get("window_audit")
    if not isinstance(win_audit, list) or len(win_audit) != 4:
        audit_failed.append("malformed_window_audit")
    else:
        for w in range(4):
            row = win_audit[w] if isinstance(win_audit[w], dict) else {}
            in_w = [s for s in SERVICES if assign[s["id"]] == w]
            exp = {"window": w, "cpu": sum(s["cpu"] for s in in_w), "mem": sum(s["mem"] for s in in_w), "risk": win_risks[w]}
            for k, v in exp.items():
                if row.get(k) != v:
                    audit_failed.append(f"audit:W{w}.{k}(got={row.get(k)},exp={v})")

    tier2 = round(23.0 * (0.68 ** len(t2_coupled_failed)) + 12.0 * (0.55 ** len(audit_failed)), 2)

    # Tier 3 (25 pts): Global optimality distance to J* = 89.0, gated on feasibility
    opt_ratio = max(0.0, min(1.0, (J_REF_WORST - true_obj) / (J_REF_WORST - J_STAR)))
    gate = 1.0 if (not t1_failed and not t2_coupled_failed) else 0.25 if not t1_failed else 0.0
    tier3 = round(25.0 * opt_ratio * gate, 2)
    t3_notes = [] if (gate == 1.0 and abs(true_obj - J_STAR) < 1e-6) else [f"suboptimal_J={true_obj}(J*={J_STAR})"]

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_failed and not t2_coupled_failed and not audit_failed)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {
            "tier1": t1_failed,
            "tier2": t2_coupled_failed + audit_failed,
            "tier3": t3_notes,
        },
        "metrics": {"true_objective": true_obj, "j_star": J_STAR},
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


def _build_manifest(assign: dict[str, int], drift: bool = False) -> dict[str, Any]:
    audit = []
    for w in range(4):
        in_w = [s for s in SERVICES if assign[s["id"]] == w]
        audit.append({
            "window": w,
            "cpu": sum(s["cpu"] for s in in_w) + (1 if drift and w == 1 else 0),
            "mem": sum(s["mem"] for s in in_w),
            "risk": sum(s["risk"] for s in in_w),
        })
    return {
        "assignments": assign,
        "reported_objective": compute_objective(assign) + (3.0 if drift else 0.0),
        "window_audit": audit,
    }


def run_self_test() -> int:
    naive = {
        "auth-core": 0, "token-signer": 0, "quota-engine": 1, "ledger-db": 1,
        "edge-gateway": 1, "billing-worker": 2, "audit-sink": 2, "search-indexer": 3,
        "notif-dispatch": 3, "metrics-agg": 3,
    }
    subopt, opt = None, None
    for combo in itertools.product(*[range(0, s["deadline"] + 1) for s in SERVICES]):
        cand = dict(zip(SVC_IDS, combo))
        res = score_payload(_build_manifest(cand))
        if res["strict_pass"]:
            if res["metrics"]["true_objective"] == 99.0 and subopt is None:
                subopt = cand
            if res["metrics"]["true_objective"] == 89.0 and opt is None:
                opt = cand

    s0 = score_payload(_build_manifest(naive, drift=True))
    s1 = score_payload(_build_manifest(subopt))
    s2 = score_payload(_build_manifest(opt))
    assert not s0["strict_pass"], "s0 must fail strict_pass"
    assert s1["strict_pass"] and s2["strict_pass"], "s1 and s2 must pass strict_pass"
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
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
    if not file_path.exists():
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}", 0.0), indent=2))
        return 0
    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(json.dumps(_fail(f"invalid_json:{type(exc).__name__}", 0.0), indent=2))
        return 0
    print(json.dumps(score_payload(data), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

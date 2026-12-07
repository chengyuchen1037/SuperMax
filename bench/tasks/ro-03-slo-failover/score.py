#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-03-slo-failover
0 LLM tokens. Evaluates `./failover_plan.json` against the proven global optimum via exhaustive enumeration.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import functools
import itertools
import json
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ro-03-slo-failover"
DOMAIN = "rule_opt"
DELIVERABLE = "failover_plan.json"

SHARDS = [
    {"id": "auth-primary",     "ingress": 4, "iops": 7, "blast": 9, "allowed": [0, 1],    "lat": [8, 13, 24]},
    {"id": "auth-replica",     "ingress": 3, "iops": 6, "blast": 8, "allowed": [1, 2],    "lat": [19, 10, 14]},
    {"id": "checkout-primary", "ingress": 5, "iops": 9, "blast": 9, "allowed": [0, 1, 2], "lat": [9, 12, 18]},
    {"id": "checkout-replica", "ingress": 4, "iops": 7, "blast": 7, "allowed": [0, 1, 2], "lat": [16, 11, 13]},
    {"id": "inventory-core",   "ingress": 4, "iops": 8, "blast": 7, "allowed": [0, 2],    "lat": [11, 20, 12]},
    {"id": "payment-vault",    "ingress": 3, "iops": 8, "blast": 9, "allowed": [0, 1, 2], "lat": [14, 9, 15]},
    {"id": "stream-router",    "ingress": 5, "iops": 5, "blast": 5, "allowed": [0, 1, 2], "lat": [10, 13, 11]},
    {"id": "fraud-scorer",     "ingress": 3, "iops": 6, "blast": 6, "allowed": [1, 2],    "lat": [22, 12, 10]},
    {"id": "telemetry-bus",    "ingress": 2, "iops": 4, "blast": 3, "allowed": [0, 1, 2], "lat": [12, 11, 9]},
]
SHARD_IDS = [s["id"] for s in SHARDS]

ANTI_AFFINITY = [
    ("auth-primary", "auth-replica"),
    ("checkout-primary", "checkout-replica"),
    ("checkout-primary", "payment-vault"),
    ("auth-primary", "payment-vault"),
]


def compute_objective(assign: dict[str, int]) -> float:
    lat_cost = sum(s["ingress"] * s["lat"][assign[s["id"]]] for s in SHARDS)
    zone_iops = [sum(s["iops"] for s in SHARDS if assign[s["id"]] == z) for z in range(3)]
    imbalance = 3.0 * (max(zone_iops) - min(zone_iops))
    sync_cost = (
        6.0 * abs(assign["auth-primary"] - assign["auth-replica"])
        + 8.0 * abs(assign["checkout-primary"] - assign["checkout-replica"])
        + 5.0 * abs(assign["checkout-primary"] - assign["inventory-core"])
    )
    contention = 0.0
    if assign["stream-router"] == assign["checkout-primary"]:
        contention += 7.0
    if assign["fraud-scorer"] == assign["payment-vault"]:
        contention += 5.0
    return round(lat_cost + imbalance + sync_cost + contention, 4)


def check_constraints(assign: dict[str, int]) -> tuple[list[str], list[str]]:
    t1_failed: list[str] = []
    for s in SHARDS:
        z = assign[s["id"]]
        if z not in s["allowed"]:
            t1_failed.append(f"ineligible:{s['id']}@Z{z}")
    for z in range(3):
        in_z = [s for s in SHARDS if assign[s["id"]] == z]
        if len(in_z) != 3:
            t1_failed.append(f"quorum_count:Z{z}={len(in_z)}")
        if sum(s["ingress"] for s in in_z) > 12:
            t1_failed.append(f"ingress_cap:Z{z}={sum(s['ingress'] for s in in_z)}")
        if sum(s["iops"] for s in in_z) > 22:
            t1_failed.append(f"iops_cap:Z{z}={sum(s['iops'] for s in in_z)}")

    t2_failed: list[str] = []
    for a, b in ANTI_AFFINITY:
        if assign[a] == assign[b]:
            t2_failed.append(f"anti_affinity:{a}&{b}@Z{assign[a]}")
    for z in range(3):
        blast = sum(s["blast"] for s in SHARDS if assign[s["id"]] == z)
        if blast > 23:
            t2_failed.append(f"blast_cap:Z{z}={blast}")
    wide_spans = sum(
        1
        for a, b in [("auth-primary", "auth-replica"), ("checkout-primary", "checkout-replica")]
        if abs(assign[a] - assign[b]) == 2
    )
    if wide_spans > 1:
        t2_failed.append("dual_trans_region_span")
    pv_zone = assign["payment-vault"]
    pv_iops = sum(s["iops"] for s in SHARDS if assign[s["id"]] == pv_zone)
    if pv_iops > 20:
        t2_failed.append(f"vault_iops_headroom:Z{pv_zone}={pv_iops}")
    return t1_failed, t2_failed


@functools.lru_cache(maxsize=1)
def solve_feasible_spectrum() -> tuple[float, float, dict[str, int], dict[str, int]]:
    feasible: list[tuple[float, dict[str, int]]] = []
    for combo in itertools.product(*[s["allowed"] for s in SHARDS]):
        cand = dict(zip(SHARD_IDS, combo))
        t1, t2 = check_constraints(cand)
        if not t1 and not t2:
            feasible.append((compute_objective(cand), cand))
    assert feasible, "Expected non-empty feasible set"
    feasible.sort(key=lambda x: x[0])
    j_star, best_cand = feasible[0]
    j_worst, worst_cand = feasible[-1]
    return j_star, max(j_worst + 15.0, j_star + 40.0), best_cand, worst_cand


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw_assign = payload.get("assignments")
    if not isinstance(raw_assign, dict) or set(raw_assign.keys()) != set(SHARD_IDS):
        return _fail("missing_or_extra_shard_keys", 0.0)
    if not all(isinstance(raw_assign[k], int) and not isinstance(raw_assign[k], bool) and 0 <= raw_assign[k] <= 2 for k in SHARD_IDS):
        return _fail("zone_index_out_of_range", 4.0)

    assign = {k: int(raw_assign[k]) for k in SHARD_IDS}
    t1_failed, t2_coupled_failed = check_constraints(assign)
    tier1 = round(40.0 * (0.72 ** len(t1_failed)), 2)

    true_obj = compute_objective(assign)
    audit_failed: list[str] = []
    rep_obj = payload.get("reported_objective")
    if not isinstance(rep_obj, (int, float)) or isinstance(rep_obj, bool) or abs(float(rep_obj) - true_obj) > 1e-2:
        audit_failed.append(f"objective_drift(reported={rep_obj},true={true_obj})")

    z_audit = payload.get("zone_audit")
    if not isinstance(z_audit, list) or len(z_audit) != 3:
        audit_failed.append("malformed_zone_audit")
    else:
        for z in range(3):
            row = z_audit[z] if isinstance(z_audit[z], dict) else {}
            in_z = [s for s in SHARDS if assign[s["id"]] == z]
            exp = {
                "zone": z,
                "count": len(in_z),
                "ingress_gbps": sum(s["ingress"] for s in in_z),
                "iops_k": sum(s["iops"] for s in in_z),
                "blast_radius": sum(s["blast"] for s in in_z),
            }
            for k, v in exp.items():
                if row.get(k) != v:
                    audit_failed.append(f"audit:Z{z}.{k}(got={row.get(k)},exp={v})")

    tier2 = round(23.0 * (0.68 ** len(t2_coupled_failed)) + 12.0 * (0.55 ** len(audit_failed)), 2)

    j_star, j_ref_worst, _, _ = solve_feasible_spectrum()
    opt_ratio = max(0.0, min(1.0, (j_ref_worst - true_obj) / (j_ref_worst - j_star)))
    gate = 1.0 if (not t1_failed and not t2_coupled_failed) else 0.25 if not t1_failed else 0.0
    tier3 = round(25.0 * opt_ratio * gate, 2)
    t3_notes = [] if (gate == 1.0 and abs(true_obj - j_star) < 1e-6) else [f"suboptimal_J={true_obj}(J*={j_star})"]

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


def _build_manifest(assign: dict[str, int], drift: bool = False) -> dict[str, Any]:
    audit = []
    for z in range(3):
        in_z = [s for s in SHARDS if assign[s["id"]] == z]
        audit.append({
            "zone": z,
            "count": len(in_z),
            "ingress_gbps": sum(s["ingress"] for s in in_z) + (1 if drift and z == 0 else 0),
            "iops_k": sum(s["iops"] for s in in_z),
            "blast_radius": sum(s["blast"] for s in in_z),
        })
    return {
        "assignments": assign,
        "reported_objective": compute_objective(assign) + (5.0 if drift else 0.0),
        "zone_audit": audit,
    }


def run_self_test() -> int:
    j_star, _, best_cand, worst_cand = solve_feasible_spectrum()
    # Construct a Tier-1-passing but Tier-2-violating draft
    naive = dict(best_cand)
    naive["payment-vault"] = naive["auth-primary"]
    for sid in SHARD_IDS:
        if sid not in ("payment-vault", "auth-primary") and best_cand[sid] == naive["auth-primary"]:
            naive[sid] = best_cand["payment-vault"]
            break

    s0 = score_payload(_build_manifest(naive, drift=True))
    s1 = score_payload(_build_manifest(worst_cand))
    s2 = score_payload(_build_manifest(best_cand))
    assert not s0["strict_pass"], "s0 must fail strict_pass"
    assert s1["strict_pass"] and s2["strict_pass"], "s1 and s2 must pass strict_pass"
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0, (
        f"unexpected ladder: {s0['total_score']} -> {s1['total_score']} -> {s2['total_score']} (J*={j_star})"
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

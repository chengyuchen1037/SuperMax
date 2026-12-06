#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-02-tariff-ledger
0 LLM tokens. Exact Decimal(ROUND_HALF_EVEN) oracle for 8-tenant multi-jurisdiction
settlement + counterfactual CUD pool transfer optimization.
"""
from __future__ import annotations
import copy
from decimal import Decimal, ROUND_HALF_EVEN
import json
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ro-02-tariff-ledger"
DOMAIN = "rule_opt"
DELIVERABLE = "settlement.json"

D = Decimal
CENT = D("0.01")

TENANTS = [
    {"id": "alpha-core", "org": "alpha", "region": "EU",   "compute_hrs": 217, "cud_hrs": 180, "storage_tb": 12, "egress_tb": 4,  "uptime_bps": 9985, "zero_retention": False, "reverse_charge": False},
    {"id": "alpha-edge", "org": "alpha", "region": "EU",   "compute_hrs": 160, "cud_hrs": 120, "storage_tb": 5,  "egress_tb": 2,  "uptime_bps": 9995, "zero_retention": True,  "reverse_charge": True},
    {"id": "alpha-ml",   "org": "alpha", "region": "NA",   "compute_hrs": 220, "cud_hrs": 260, "storage_tb": 18, "egress_tb": 6,  "uptime_bps": 9940, "zero_retention": False, "reverse_charge": False},
    {"id": "beta-lake",  "org": "beta",  "region": "APAC", "compute_hrs": 410, "cud_hrs": 300, "storage_tb": 30, "egress_tb": 3,  "uptime_bps": 9992, "zero_retention": False, "reverse_charge": False},
    {"id": "beta-pay",   "org": "beta",  "region": "EU",   "compute_hrs": 190, "cud_hrs": 150, "storage_tb": 8,  "egress_tb": 1,  "uptime_bps": 9970, "zero_retention": True,  "reverse_charge": False},
    {"id": "beta-risk",  "org": "beta",  "region": "NA",   "compute_hrs": 95,  "cud_hrs": 100, "storage_tb": 4,  "egress_tb": 5,  "uptime_bps": 9999, "zero_retention": False, "reverse_charge": False},
    {"id": "gamma-cdn",  "org": "gamma", "region": "APAC", "compute_hrs": 130, "cud_hrs": 80,  "storage_tb": 6,  "egress_tb": 11, "uptime_bps": 9945, "zero_retention": False, "reverse_charge": False},
    {"id": "gamma-gov",  "org": "gamma", "region": "EU",   "compute_hrs": 280, "cud_hrs": 280, "storage_tb": 20, "egress_tb": 2,  "uptime_bps": 9980, "zero_retention": False, "reverse_charge": True},
]

VOUCHER_POOLS = {"alpha": D("600.00"), "beta": D("450.00"), "gamma": D("0.00")}
TENANT_FIELDS = [
    "gross_compute", "net_compute", "storage_fee", "egress_fee",
    "sovereign_surcharge", "sla_credit", "voucher_applied",
    "net_pre_tax", "tax", "post_tax_total",
]


def r2(val: Decimal) -> Decimal:
    return val.quantize(CENT, rounding=ROUND_HALF_EVEN)


def compute_ledger(rows: list[dict[str, Any]]) -> dict[str, Any]:
    pools = {k: v for k, v in VOUCHER_POOLS.items()}
    ordered = sorted(rows, key=lambda x: (x["org"], x["id"]))
    out_by_id: dict[str, dict[str, float]] = {}

    for t in ordered:
        hrs = D(t["compute_hrs"])
        cud = D(t["cud_hrs"])
        b1 = min(hrs, D(100)) * D("4.00")
        b2 = max(D(0), min(hrs, D(300)) - D(100)) * D("3.20")
        b3 = max(D(0), hrs - D(300)) * D("2.50")
        gross = r2(b1 + b2 + b3)

        covered = min(hrs, cud)
        unused = max(D(0), cud - hrs)
        net_comp = r2(gross * (D(1) - D("0.30") * covered / hrs) + D("1.20") * unused)
        storage = r2(D(t["storage_tb"]) * D("22.00"))
        egress = r2(max(D(0), D(t["egress_tb"]) - D(1)) * D("85.00"))

        if t["region"] == "EU":
            s_rate = D("0.05") if t["zero_retention"] else D("0.12")
            sov = r2(s_rate * (net_comp + storage))
        else:
            sov = D("0.00")

        pre_credit_base = r2(net_comp + storage + sov)
        up = t["uptime_bps"]
        c_rate = D("0.00") if up >= 9990 else D("0.10") if up >= 9950 else D("0.25")
        sla = min(r2(pre_credit_base * c_rate), r2(D("0.40") * net_comp))
        pre_voucher = r2(pre_credit_base - sla + egress)

        rem_pool = pools[t["org"]]
        voucher = min(rem_pool, pre_voucher)
        pools[t["org"]] = r2(rem_pool - voucher)
        net_pre_tax = r2(pre_voucher - voucher)

        if t["region"] == "EU":
            tax = D("0.00") if t["reverse_charge"] else r2(D("0.20") * net_pre_tax)
        elif t["region"] == "APAC":
            tax = r2(D("0.09") * net_pre_tax)
        else:
            taxable_na = max(D("0.00"), r2((pre_credit_base - sla) - voucher))
            tax = r2(D("0.0825") * taxable_na)

        post_tax = r2(net_pre_tax + tax)
        out_by_id[t["id"]] = {
            "id": t["id"],
            "gross_compute": float(gross),
            "net_compute": float(net_comp),
            "storage_fee": float(storage),
            "egress_fee": float(egress),
            "sovereign_surcharge": float(sov),
            "sla_credit": float(sla),
            "voucher_applied": float(voucher),
            "net_pre_tax": float(net_pre_tax),
            "tax": float(tax),
            "post_tax_total": float(post_tax),
        }

    org_totals: dict[str, dict[str, float]] = {}
    for org in ("alpha", "beta", "gamma"):
        members = [out_by_id[t["id"]] for t in rows if t["org"] == org]
        org_totals[org] = {
            "net_pre_tax": float(r2(sum((D(str(m["net_pre_tax"])) for m in members), D("0.00")))),
            "tax": float(r2(sum((D(str(m["tax"])) for m in members), D("0.00")))),
            "post_tax_total": float(r2(sum((D(str(m["post_tax_total"])) for m in members), D("0.00")))),
        }

    grand = {
        k: float(r2(sum((D(str(org_totals[o][k])) for o in ("alpha", "beta", "gamma")), D("0.00"))))
        for k in ("net_pre_tax", "tax", "post_tax_total")
    }
    return {
        "tenants": [out_by_id[t["id"]] for t in TENANTS],
        "org_totals": org_totals,
        "grand_totals": grand,
    }


def compute_oracle() -> dict[str, Any]:
    base = compute_ledger(TENANTS)
    base_alpha = D(str(base["org_totals"]["alpha"]["post_tax_total"]))
    best_delta = 0
    best_post = base_alpha

    for delta in range(-50, 51):
        mut = copy.deepcopy(TENANTS)
        for t in mut:
            if t["id"] == "alpha-core":
                t["cud_hrs"] = 180 + delta
            elif t["id"] == "alpha-ml":
                t["cud_hrs"] = 260 - delta
        cand_post = D(str(compute_ledger(mut)["org_totals"]["alpha"]["post_tax_total"]))
        if cand_post < best_post or (cand_post == best_post and abs(delta) < abs(best_delta)):
            best_post = cand_post
            best_delta = delta

    base["alpha_cud_optimization"] = {
        "best_delta_hours": best_delta,
        "baseline_alpha_post_tax": float(base_alpha),
        "optimized_alpha_post_tax": float(best_post),
        "net_savings": float(r2(base_alpha - best_post)),
    }
    return base


ORACLE = compute_oracle()


def _num_ok(got: Any, exp: float, tol: float) -> bool:
    return isinstance(got, (int, float)) and not isinstance(got, bool) and abs(float(got) - exp) <= tol


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict) or not isinstance(payload.get("tenants"), list):
        return _fail("malformed_root_or_tenants")

    by_id = {row.get("id"): row for row in payload["tenants"] if isinstance(row, dict) and isinstance(row.get("id"), str)}
    exp_by_id = {row["id"]: row for row in ORACLE["tenants"]}

    # Tier 1 (40 pts): All 8 tenants present + base fees (`gross_compute`, `net_compute`, `storage_fee`, `egress_fee`) within $0.05
    t1_v: list[str] = []
    t1_hits, t1_total = 0, 8 * 4
    for tid, exp in exp_by_id.items():
        got = by_id.get(tid)
        if not got:
            t1_v.append(f"missing_tenant:{tid}")
            continue
        for f in ("gross_compute", "net_compute", "storage_fee", "egress_fee"):
            if _num_ok(got.get(f), exp[f], 0.05):
                t1_hits += 1
            else:
                t1_v.append(f"base:{tid}.{f}(got={got.get(f)},exp={exp[f]})")
    tier1 = round(40.0 * (t1_hits / t1_total), 2)

    # Tier 2 (35 pts): Penny-exact ($0.01) across all 6 coupled exception/voucher/tax fields (24 pts)
    #                  + org_totals & grand_totals exact reconciliation (11 pts)
    t2_v: list[str] = []
    coupled_fields = ("sovereign_surcharge", "sla_credit", "voucher_applied", "net_pre_tax", "tax", "post_tax_total")
    t2_hits, t2_total = 0, 8 * len(coupled_fields)
    for tid, exp in exp_by_id.items():
        got = by_id.get(tid, {})
        for f in coupled_fields:
            if _num_ok(got.get(f), exp[f], 0.01):
                t2_hits += 1
            else:
                t2_v.append(f"exact:{tid}.{f}(got={got.get(f)},exp={exp[f]})")

    rec_hits, rec_total = 0, 12
    got_orgs = payload.get("org_totals") if isinstance(payload.get("org_totals"), dict) else {}
    for org in ("alpha", "beta", "gamma"):
        go = got_orgs.get(org) if isinstance(got_orgs.get(org), dict) else {}
        for k in ("net_pre_tax", "tax", "post_tax_total"):
            if _num_ok(go.get(k), ORACLE["org_totals"][org][k], 0.01):
                rec_hits += 1
            else:
                t2_v.append(f"org_total:{org}.{k}(got={go.get(k)},exp={ORACLE['org_totals'][org][k]})")

    got_grand = payload.get("grand_totals") if isinstance(payload.get("grand_totals"), dict) else {}
    for k in ("net_pre_tax", "tax", "post_tax_total"):
        if _num_ok(got_grand.get(k), ORACLE["grand_totals"][k], 0.01):
            rec_hits += 1
        else:
            t2_v.append(f"grand_total:{k}(got={got_grand.get(k)},exp={ORACLE['grand_totals'][k]})")

    tier2 = round(24.0 * (t2_hits / t2_total) + 11.0 * (rec_hits / rec_total), 2)

    # Tier 3 (25 pts): Counterfactual CUD transfer optimization (`alpha_cud_optimization`)
    t3_v: list[str] = []
    opt_got = payload.get("alpha_cud_optimization") if isinstance(payload.get("alpha_cud_optimization"), dict) else {}
    opt_exp = ORACLE["alpha_cud_optimization"]
    t3_pts = 0.0

    got_delta = opt_got.get("best_delta_hours")
    if isinstance(got_delta, int) and not isinstance(got_delta, bool):
        diff = abs(got_delta - opt_exp["best_delta_hours"])
        if diff == 0:
            t3_pts += 10.0
        elif diff <= 5:
            t3_pts += 5.0
            t3_v.append(f"near_delta(got={got_delta},exp={opt_exp['best_delta_hours']})")
        else:
            t3_v.append(f"wrong_delta(got={got_delta},exp={opt_exp['best_delta_hours']})")
    else:
        t3_v.append("missing_best_delta_hours")

    for k, weight in (("baseline_alpha_post_tax", 4.0), ("optimized_alpha_post_tax", 6.0), ("net_savings", 5.0)):
        if _num_ok(opt_got.get(k), opt_exp[k], 0.01):
            t3_pts += weight
        elif _num_ok(opt_got.get(k), opt_exp[k], 2.00):
            t3_pts += weight * 0.4
            t3_v.append(f"approx_opt:{k}(got={opt_got.get(k)},exp={opt_exp[k]})")
        else:
            t3_v.append(f"wrong_opt:{k}(got={opt_got.get(k)},exp={opt_exp[k]})")

    tier3 = round(t3_pts, 2)
    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (len(t1_v) == 0 and len(t2_v) == 0 and len(t3_v) == 0)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1_v, "tier2": t2_v, "tier3": t3_v},
        "metrics": {"oracle_best_delta": opt_exp["best_delta_hours"], "oracle_net_savings": opt_exp["net_savings"]},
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


def run_self_test() -> int:
    # Archetype 0: Naive single-pass (taxes NA egress by mistake + skips CUD shift optimization)
    naive = copy.deepcopy(ORACLE)
    for row in naive["tenants"]:
        if row["id"] in ("alpha-ml", "beta-risk"):
            row["tax"] = round(row["net_pre_tax"] * 0.0825, 2)
            row["post_tax_total"] = round(row["net_pre_tax"] + row["tax"], 2)
    naive["alpha_cud_optimization"] = {"best_delta_hours": 0, "baseline_alpha_post_tax": 0.0, "optimized_alpha_post_tax": 0.0, "net_savings": 0.0}

    # Archetype 1: Exact ledger, suboptimal CUD shift (guesses delta=20 instead of exact optimum)
    feasible_subopt = copy.deepcopy(ORACLE)
    feasible_subopt["alpha_cud_optimization"]["best_delta_hours"] = 20
    feasible_subopt["alpha_cud_optimization"]["optimized_alpha_post_tax"] += 15.0
    feasible_subopt["alpha_cud_optimization"]["net_savings"] -= 15.0

    # Archetype 2: Exact oracle
    s0 = score_payload(naive)
    s1 = score_payload(feasible_subopt)
    s2 = score_payload(ORACLE)
    assert not s0["strict_pass"] and not s1["strict_pass"] and s2["strict_pass"]
    assert 50.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]], "best_delta": ORACLE["alpha_cud_optimization"]["best_delta_hours"]}))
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
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}"), indent=2))
        return 0
    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(json.dumps(_fail(f"invalid_json:{type(exc).__name__}"), indent=2))
        return 0
    print(json.dumps(score_payload(data), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

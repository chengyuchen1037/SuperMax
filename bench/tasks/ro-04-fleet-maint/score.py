#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-04-fleet-maint
0 LLM tokens. Evaluates `./maintenance_schedule.json` across 20 jobs and 4 service bays
with calibration blackouts, sequence-dependent family setup times, 8 precedence edges,
hourly 24 kW power cap, and continuous optimality against proven global minimum J* = 1460.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

TASK_ID = "ro-04-fleet-maint"
DOMAIN = "rule_opt"
DELIVERABLE = "maintenance_schedule.json"

BLACKOUTS = {0: (18, 21), 1: (22, 25), 2: (14, 17), 3: (26, 29)}
SETUP = [
    [0, 3, 2, 4],
    [2, 0, 3, 3],
    [3, 2, 0, 2],
    [4, 3, 2, 0],
]
JOBS = [
    {"id": "J01", "fam": 0, "dur": 4, "kw": 8, "w": 5, "rel": 0,  "dead": 16, "allowed": [0, 1],    "cost": [18, 26, 99, 99]},
    {"id": "J02", "fam": 0, "dur": 3, "kw": 7, "w": 4, "rel": 2,  "dead": 20, "allowed": [0, 1, 2], "cost": [16, 22, 25, 99]},
    {"id": "J03", "fam": 0, "dur": 5, "kw": 9, "w": 5, "rel": 0,  "dead": 24, "allowed": [0, 2],    "cost": [20, 99, 28, 99]},
    {"id": "J04", "fam": 0, "dur": 3, "kw": 6, "w": 3, "rel": 6,  "dead": 30, "allowed": [0, 1, 3], "cost": [15, 19, 99, 24]},
    {"id": "J05", "fam": 0, "dur": 4, "kw": 7, "w": 3, "rel": 12, "dead": 38, "allowed": [0, 2, 3], "cost": [17, 99, 21, 26]},
    {"id": "J06", "fam": 1, "dur": 4, "kw": 9, "w": 5, "rel": 0,  "dead": 18, "allowed": [1, 2],    "cost": [99, 17, 25, 99]},
    {"id": "J07", "fam": 1, "dur": 3, "kw": 6, "w": 4, "rel": 3,  "dead": 22, "allowed": [0, 1, 3], "cost": [24, 15, 99, 22]},
    {"id": "J08", "fam": 1, "dur": 5, "kw": 8, "w": 4, "rel": 4,  "dead": 28, "allowed": [1, 2, 3], "cost": [99, 19, 24, 27]},
    {"id": "J09", "fam": 1, "dur": 3, "kw": 7, "w": 3, "rel": 10, "dead": 34, "allowed": [0, 1, 2], "cost": [23, 16, 20, 99]},
    {"id": "J10", "fam": 1, "dur": 4, "kw": 6, "w": 2, "rel": 16, "dead": 42, "allowed": [1, 3],    "cost": [99, 18, 99, 21]},
    {"id": "J11", "fam": 2, "dur": 3, "kw": 8, "w": 5, "rel": 0,  "dead": 14, "allowed": [2, 3],    "cost": [99, 99, 15, 23]},
    {"id": "J12", "fam": 2, "dur": 4, "kw": 7, "w": 4, "rel": 1,  "dead": 22, "allowed": [0, 2, 3], "cost": [25, 99, 17, 22]},
    {"id": "J13", "fam": 2, "dur": 4, "kw": 8, "w": 4, "rel": 6,  "dead": 29, "allowed": [1, 2],    "cost": [99, 23, 16, 99]},
    {"id": "J14", "fam": 2, "dur": 5, "kw": 6, "w": 3, "rel": 12, "dead": 36, "allowed": [0, 2, 3], "cost": [24, 99, 18, 21]},
    {"id": "J15", "fam": 2, "dur": 3, "kw": 5, "w": 2, "rel": 18, "dead": 44, "allowed": [1, 2, 3], "cost": [99, 22, 15, 19]},
    {"id": "J16", "fam": 3, "dur": 4, "kw": 9, "w": 5, "rel": 0,  "dead": 17, "allowed": [1, 3],    "cost": [99, 26, 99, 17]},
    {"id": "J17", "fam": 3, "dur": 4, "kw": 7, "w": 4, "rel": 4,  "dead": 24, "allowed": [2, 3],    "cost": [99, 99, 24, 16]},
    {"id": "J18", "fam": 3, "dur": 3, "kw": 8, "w": 4, "rel": 8,  "dead": 28, "allowed": [0, 1, 3], "cost": [26, 23, 99, 15]},
    {"id": "J19", "fam": 3, "dur": 5, "kw": 7, "w": 3, "rel": 14, "dead": 39, "allowed": [0, 3],    "cost": [25, 99, 99, 18]},
    {"id": "J20", "fam": 3, "dur": 4, "kw": 6, "w": 2, "rel": 20, "dead": 46, "allowed": [1, 2, 3], "cost": [99, 24, 22, 16]},
]
JOB_BY_ID = {j["id"]: j for j in JOBS}
PRECEDENCES = [
    ("J01", "J07"), ("J06", "J13"), ("J11", "J17"), ("J16", "J04"),
    ("J02", "J09"), ("J12", "J19"), ("J08", "J15"), ("J18", "J20"),
]

# Mathematically proven exact global minimum (primal = relaxed MIP dual bound = 1460)
J_STAR = 1460
J_REF_WORST = 1980

PROVEN_OPTIMAL_SCHEDULE = [
    {"id": "J01", "bay": 0, "start": 0, "end": 4},
    {"id": "J02", "bay": 0, "start": 4, "end": 7},
    {"id": "J03", "bay": 0, "start": 12, "end": 17},
    {"id": "J04", "bay": 0, "start": 21, "end": 24},
    {"id": "J05", "bay": 0, "start": 24, "end": 28},
    {"id": "J06", "bay": 1, "start": 0, "end": 4},
    {"id": "J07", "bay": 1, "start": 7, "end": 10},
    {"id": "J08", "bay": 1, "start": 13, "end": 18},
    {"id": "J09", "bay": 1, "start": 10, "end": 13},
    {"id": "J10", "bay": 1, "start": 18, "end": 22},
    {"id": "J11", "bay": 2, "start": 5, "end": 8},
    {"id": "J12", "bay": 2, "start": 1, "end": 5},
    {"id": "J13", "bay": 2, "start": 8, "end": 12},
    {"id": "J14", "bay": 2, "start": 17, "end": 22},
    {"id": "J15", "bay": 2, "start": 22, "end": 25},
    {"id": "J16", "bay": 3, "start": 4, "end": 8},
    {"id": "J17", "bay": 3, "start": 11, "end": 15},
    {"id": "J18", "bay": 3, "start": 8, "end": 11},
    {"id": "J19", "bay": 3, "start": 15, "end": 20},
    {"id": "J20", "bay": 3, "start": 20, "end": 24},
]


def is_strict_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def score_payload(payload: Any, extra_files: list[str] | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw_sched = payload.get("schedule")
    if not isinstance(raw_sched, list) or len(raw_sched) != 20:
        return _fail("schedule_must_have_20_entries", 4.0)

    placed: dict[str, dict[str, int]] = {}
    for row in raw_sched:
        if not isinstance(row, dict):
            return _fail("non_object_schedule_entry", 6.0)
        jid = row.get("id")
        bay, st, en = row.get("bay"), row.get("start"), row.get("end")
        if jid not in JOB_BY_ID or jid in placed:
            return _fail(f"invalid_or_duplicate_job_id:{jid}", 8.0)
        if not (is_strict_int(bay) and is_strict_int(st) and is_strict_int(en)):
            return _fail(f"non_integer_fields:{jid}", 10.0)
        if not (0 <= bay <= 3 and 0 <= st < en <= 48):
            return _fail(f"out_of_horizon_bounds:{jid}", 12.0)
        placed[jid] = {"bay": bay, "start": st, "end": en}

    t1_failed: list[str] = []
    t2_coupled_failed: list[str] = []

    if extra_files:
        t2_coupled_failed.append(f"scratch_files:{','.join(extra_files[:3])}")

    # Tier 1: Individual job eligibility, duration, release, deadline, bay count, blackout
    for j in JOBS:
        jid = j["id"]
        p = placed[jid]
        if p["bay"] not in j["allowed"]:
            t1_failed.append(f"ineligible_bay:{jid}@B{p['bay']}")
        if p["end"] - p["start"] != j["dur"]:
            t1_failed.append(f"duration_mismatch:{jid}")
        if p["start"] < j["rel"] or p["end"] > j["dead"]:
            t1_failed.append(f"window_violation:{jid}[{p['start']},{p['end']}]")
        bs, be = BLACKOUTS[p["bay"]]
        if not (p["end"] <= bs or p["start"] >= be):
            t1_failed.append(f"blackout_overlap:{jid}@B{p['bay']}")

    for b in range(4):
        cnt = sum(1 for p in placed.values() if p["bay"] == b)
        if not (4 <= cnt <= 6):
            t1_failed.append(f"bay_job_count:B{b}={cnt}")

    # Tier 2: Non-overlap + sequence-dependent setup, precedence handoffs, hourly power <= 24, summary audit
    total_setup = 0
    for b in range(4):
        b_jobs = sorted(
            [(placed[j["id"]]["start"], placed[j["id"]]["end"], j["id"], j["fam"]) for j in JOBS if placed[j["id"]]["bay"] == b],
            key=lambda x: (x[0], x[1]),
        )
        for k in range(len(b_jobs) - 1):
            s1, e1, id1, f1 = b_jobs[k]
            s2, e2, id2, f2 = b_jobs[k + 1]
            req_setup = SETUP[f1][f2]
            total_setup += req_setup
            if s2 < e1:
                t1_failed.append(f"bay_overlap:B{b}:{id1}&{id2}")
            elif s2 < e1 + req_setup:
                t2_coupled_failed.append(f"setup_shortfall:B{b}:{id1}->{id2}(need={req_setup})")

    for u_id, v_id in PRECEDENCES:
        if placed[v_id]["start"] < placed[u_id]["end"] + 1:
            t2_coupled_failed.append(f"precedence:{u_id}->{v_id}")

    hourly_power = [0] * 48
    for j in JOBS:
        p = placed[j["id"]]
        for t in range(p["start"], p["end"]):
            hourly_power[t] += j["kw"]
    peak_kw = max(hourly_power) if hourly_power else 0
    over_hours = [t for t, pw in enumerate(hourly_power) if pw > 24]
    if over_hours:
        t2_coupled_failed.append(f"power_cap_exceeded:max={peak_kw}kW@t={over_hours[0]}")

    makespan = max(p["end"] for p in placed.values())
    total_bay_cost = sum(j["cost"][placed[j["id"]]["bay"]] for j in JOBS)
    weighted_flow = sum(j["w"] * (placed[j["id"]]["end"] - j["rel"]) for j in JOBS)
    true_obj = total_bay_cost + weighted_flow + 12 * makespan + 14 * total_setup + 8 * peak_kw

    audit_failed: list[str] = []
    summ = payload.get("summary")
    if not isinstance(summ, dict):
        audit_failed.append("missing_summary_object")
    else:
        exp_summary = {
            "makespan": makespan,
            "total_bay_cost": total_bay_cost,
            "weighted_flow_cost": weighted_flow,
            "total_setup_hours": total_setup,
            "peak_power_kw": peak_kw,
            "reported_objective": true_obj,
        }
        for k, v in exp_summary.items():
            if summ.get(k) != v:
                audit_failed.append(f"summary.{k}(got={summ.get(k)},exp={v})")

    tier1 = round(40.0 * (0.74 ** len(t1_failed)), 2)
    tier2 = round(23.0 * (0.68 ** len(t2_coupled_failed)) + 12.0 * (0.58 ** len(audit_failed)), 2)

    opt_ratio = max(0.0, min(1.0, (J_REF_WORST - true_obj) / (J_REF_WORST - J_STAR)))
    gate = 1.0 if (not t1_failed and not t2_coupled_failed) else 0.2 if not t1_failed else 0.0
    tier3 = round(25.0 * (opt_ratio ** 1.25) * gate, 2)
    t3_notes = [] if (gate == 1.0 and true_obj <= J_STAR) else [f"suboptimal_J={true_obj}(J*={J_STAR})"]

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
        "metrics": {
            "true_objective": true_obj,
            "j_star": J_STAR,
            "makespan": makespan,
            "total_setup_hours": total_setup,
            "peak_power_kw": peak_kw,
        },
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


def _wrap_schedule(sched: list[dict[str, int]], drift: bool = False) -> dict[str, Any]:
    placed = {r["id"]: r for r in sched}
    total_setup = 0
    for b in range(4):
        bj = sorted([r for r in sched if r["bay"] == b], key=lambda x: x["start"])
        for k in range(len(bj) - 1):
            total_setup += SETUP[JOB_BY_ID[bj[k]["id"]]["fam"]][JOB_BY_ID[bj[k + 1]["id"]]["fam"]]
    pw = [0] * 48
    for r in sched:
        kw = JOB_BY_ID[r["id"]]["kw"]
        for t in range(r["start"], r["end"]):
            pw[t] += kw
    ms = max(r["end"] for r in sched)
    bc = sum(JOB_BY_ID[r["id"]]["cost"][r["bay"]] for r in sched)
    wf = sum(JOB_BY_ID[r["id"]]["w"] * (r["end"] - JOB_BY_ID[r["id"]]["rel"]) for r in sched)
    pk = max(pw)
    obj = bc + wf + 12 * ms + 14 * total_setup + 8 * pk
    return {
        "schedule": sched,
        "summary": {
            "makespan": ms,
            "total_bay_cost": bc,
            "weighted_flow_cost": wf,
            "total_setup_hours": total_setup,
            "peak_power_kw": pk,
            "reported_objective": obj + (15 if drift else 0),
        },
    }


def _build_edd_greedy() -> list[dict[str, int]]:
    order = sorted(JOBS, key=lambda j: (j["dead"], j["rel"]))
    pred = {j["id"]: [] for j in JOBS}
    for u, v in PRECEDENCES:
        pred[v].append(u)
    done: dict[str, dict[str, int]] = {}
    bay_end = [0] * 4
    power = [0] * 48
    rem = list(order)
    while rem:
        for j in list(rem):
            if any(p not in done for p in pred[j["id"]]):
                continue
            b = j["fam"]
            est = max([j["rel"], bay_end[b]] + [done[p]["end"] + 1 for p in pred[j["id"]]])
            bs, be = BLACKOUTS[b]
            for s in range(est, j["dead"] - j["dur"] + 1):
                e = s + j["dur"]
                if not (e <= bs or s >= be):
                    continue
                if all(power[t] + j["kw"] <= 24 for t in range(s, e)):
                    bay_end[b] = e
                    for t in range(s, e):
                        power[t] += j["kw"]
                    done[j["id"]] = {"id": j["id"], "bay": b, "start": s, "end": e}
                    rem.remove(j)
                    break
            if j["id"] in done:
                break
    return [done[j["id"]] for j in JOBS]


def run_self_test() -> int:
    edd = _build_edd_greedy()
    # Draft 0: precedence + power-cap violation + audit drift
    draft = [dict(r) for r in edd]
    for r in draft:
        if r["id"] == "J07":
            r["start"] = 3
            r["end"] = 6
    s0 = score_payload(_wrap_schedule(draft, drift=True))
    s1 = score_payload(_wrap_schedule(edd))
    s2 = score_payload(_wrap_schedule(PROVEN_OPTIMAL_SCHEDULE))
    assert not s0["strict_pass"], "s0 must fail strict_pass"
    assert s1["strict_pass"] and s2["strict_pass"], f"s1/s2 strict fail: {s1} / {s2}"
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
    if not file_path.exists():
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}", 0.0), indent=2))
        return 0
    extra = []
    if target.is_dir():
        extra = sorted(p.name for p in ws.iterdir() if p.name != DELIVERABLE and not p.name.startswith("."))
    try:
        data = json.loads(file_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(json.dumps(_fail(f"invalid_json:{type(exc).__name__}", 0.0), indent=2))
        return 0
    print(json.dumps(score_payload(data, extra), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

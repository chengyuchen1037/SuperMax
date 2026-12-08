#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-05-vrptw-fleet
0 LLM tokens. Evaluates `./fleet_routes.json` across 120 customers, 6 fast-charging
stations, dual weight/volume capacities, customer time windows, chosen depot departure
times, EV battery physics, and continuous optimality against reference champion J* = 37004.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import json
import math
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ro-05-vrptw-fleet"
DOMAIN = "rule_opt"
DELIVERABLE = "fleet_routes.json"

DEPOT = (500, 500)
CHARGERS: dict[str, tuple[int, int]] = {
    "S1": (250, 250),
    "S2": (750, 250),
    "S3": (850, 500),
    "S4": (750, 750),
    "S5": (250, 750),
    "S6": (150, 500),
}
HUBS = [(200, 220), (800, 200), (860, 540), (760, 800), (220, 780), (160, 480)]

MAX_VEHICLES = 15
MAX_KG = 320
MAX_VOL = 460
BATT_CAP = 1150
HORIZON = 1440

J_STAR = 37004
J_REF_WORST = 62000

CHAMPION_COMPACT: list[list[Any]] = [[42, "C115,C053,C020,C119,S4,C108,C042,C024,C006,C010,C105,C035"], [835, "S5,C103,C037,C019,C001,C067,C049,C056,C074,C005,C038,C060"], [161, "C075,C086,C104,C002,C068,C057,C039,S1,C003,C021,C087,C069"], [796, "C026,C092,C044,S6,C008,C085,C111,C093,C027,C009"], [453, "C098,C116,C032,C014,S6,C062,C091,C080,C007,C073"], [366, "C050,C120,C072,C054,S4,C018,C102,C084,C036,C025,C066"], [794, "C048,C096,S4,C114,C012,C078,C041,C089,C107,C023,C100,C071"], [742, "C011,C059,C077,S3,C034,C052,C118,C110,C082,C016,C045"], [493, "C029,C047,C113,S3,C015,C095,C106,C088,C022,C004,C030"], [517, "C058,C040,C055,C099,C051,C117,S1,C033,C063,C070,C081"], [173, "C064,S2,C046,C112,C028,C094,C076,C101,C017,C083"], [177, "C031,C097,S5,C090,C013,C043,C079,C061,C109,C065"]]


def is_strict_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def dist_xy(p1: tuple[int, int], p2: tuple[int, int]) -> int:
    return int(math.ceil(math.hypot(p1[0] - p2[0], p1[1] - p2[1])))


def build_instance() -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, int]], dict[str, dict[str, int]]]:
    custs: dict[str, dict[str, Any]] = {}
    for i in range(1, 121):
        h = (i * 7 + 3) % 6
        if i % 5 == 0:
            x = (i * 173 + 91) % 920 + 40
            y = (i * 251 + 137) % 920 + 40
        else:
            x = HUBS[h][0] + ((i * 61 + 17) % 161) - 80
            y = HUBS[h][1] + ((i * 97 + 29) % 161) - 80
        kg = 12 + ((i * 37 + 11) % 34)
        vol = 18 + ((i * 53 + 7) % 48)
        srv = 8 + (i % 7) * 2
        d0 = int(math.ceil(dist_xy(DEPOT, (x, y)) / 12.0))
        center_t = 110 + ((i * 109 + h * 190) % 1020)
        half_w = 60 + ((i * 29) % 80)
        earliest = max(d0, center_t - half_w)
        latest = min(1350 - srv - d0, earliest + 2 * half_w)
        cid = f"C{i:03d}"
        custs[cid] = {
            "id": cid,
            "x": x,
            "y": y,
            "kg": kg,
            "vol": vol,
            "srv": srv,
            "early": earliest,
            "late": latest,
        }
    nodes = {"D0": DEPOT, **CHARGERS, **{k: (v["x"], v["y"]) for k, v in custs.items()}}
    dist = {u: {v: dist_xy(p1, p2) for v, p2 in nodes.items()} for u, p1 in nodes.items()}
    tmin = {u: {v: int(math.ceil(dist[u][v] / 12.0)) for v in nodes} for u in nodes}
    return custs, dist, tmin


CUSTS, DIST, TMIN = build_instance()


def score_payload(payload: Any, extra_files: list[str] | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw_routes = payload.get("routes")
    if not isinstance(raw_routes, list) or len(raw_routes) == 0:
        return _fail("routes_must_be_non_empty_list", 4.0)
    if len(raw_routes) > 120:
        return _fail("too_many_routes", 6.0)

    t1_failed: list[str] = []
    t2_coupled_failed: list[str] = []

    if extra_files:
        t2_coupled_failed.append(f"scratch_files:{','.join(extra_files[:3])}")

    num_vehicles = len(raw_routes)
    if num_vehicles > MAX_VEHICLES:
        t2_coupled_failed.append(f"fleet_cap_exceeded:{num_vehicles}>{MAX_VEHICLES}")

    seen_vids: set[str] = set()
    seen_custs: dict[str, int] = {}

    total_dist = 0
    total_wait = 0
    total_charge = 0
    makespan_ret = 0

    for r_idx, row in enumerate(raw_routes):
        if not isinstance(row, dict):
            return _fail(f"route_not_object:{r_idx}", 8.0)
        vid = row.get("vehicle_id")
        dep = row.get("depart_min")
        stops = row.get("stops")
        if not isinstance(vid, str) or not vid.strip() or vid in seen_vids:
            t1_failed.append(f"invalid_or_dup_vehicle_id:{vid}")
        else:
            seen_vids.add(vid)
        if not is_strict_int(dep) or not (0 <= dep <= HORIZON):
            return _fail(f"invalid_depart_min:route_{r_idx}", 10.0)
        if not isinstance(stops, list) or len(stops) == 0:
            return _fail(f"empty_stops:route_{r_idx}", 10.0)

        kg_sum = 0
        vol_sum = 0
        cust_in_route = 0
        chargers_in_route = 0
        batt = BATT_CAP
        t = dep
        prev = "D0"

        for s in stops:
            if not isinstance(s, str) or s == "D0" or (s not in CUSTS and s not in CHARGERS):
                return _fail(f"invalid_stop_id:{s}", 12.0)
            d = DIST[prev][s]
            tm = TMIN[prev][s]
            batt -= d
            if batt < 0:
                t2_coupled_failed.append(f"battery_depleted:{vid}@{prev}->{s}({batt})")
                batt = 0
            t += tm
            total_dist += d

            if s in CHARGERS:
                chargers_in_route += 1
                if prev in CHARGERS:
                    t1_failed.append(f"consecutive_chargers:{vid}@{s}")
                if chargers_in_route > 2:
                    t1_failed.append(f"too_many_charges:{vid}({chargers_in_route})")
                ch_min = int(math.ceil((BATT_CAP - batt) / 25.0)) + 6
                t += ch_min
                total_charge += ch_min
                batt = BATT_CAP
            else:
                cust_in_route += 1
                seen_custs[s] = seen_custs.get(s, 0) + 1
                c = CUSTS[s]
                kg_sum += c["kg"]
                vol_sum += c["vol"]
                if t < c["early"]:
                    w = c["early"] - t
                    total_wait += w
                    t = c["early"]
                if t > c["late"]:
                    t1_failed.append(f"late_arrival:{vid}@{s}({t}>{c['late']})")
                t += c["srv"]
            prev = s

        if cust_in_route == 0:
            t1_failed.append(f"route_without_customers:{vid}")
        if kg_sum > MAX_KG:
            t1_failed.append(f"kg_exceeded:{vid}({kg_sum}>{MAX_KG})")
        if vol_sum > MAX_VOL:
            t1_failed.append(f"vol_exceeded:{vid}({vol_sum}>{MAX_VOL})")

        d_ret = DIST[prev]["D0"]
        batt -= d_ret
        if batt < 0:
            t2_coupled_failed.append(f"battery_depleted_return:{vid}({batt})")
        t += TMIN[prev]["D0"]
        total_dist += d_ret
        if t > HORIZON:
            t2_coupled_failed.append(f"horizon_exceeded:{vid}({t}>{HORIZON})")
        if t > makespan_ret:
            makespan_ret = t

    missing = [cid for cid in CUSTS if seen_custs.get(cid, 0) == 0]
    dups = [cid for cid, cnt in seen_custs.items() if cnt > 1]
    if missing:
        t1_failed.append(f"missing_customers:{len(missing)}({','.join(missing[:3])})")
    if dups:
        t1_failed.append(f"duplicate_customers:{len(dups)}({','.join(dups[:3])})")

    true_obj = 1200 * num_vehicles + total_dist + 4 * total_wait + 6 * total_charge + 2 * makespan_ret

    audit_failed: list[str] = []
    summ = payload.get("summary")
    if not isinstance(summ, dict):
        audit_failed.append("missing_summary_object")
    else:
        exp_summary = {
            "num_vehicles": num_vehicles,
            "total_distance": total_dist,
            "total_wait_min": total_wait,
            "total_charge_min": total_charge,
            "makespan_return_min": makespan_ret,
            "reported_objective": true_obj,
        }
        for k, v in exp_summary.items():
            if summ.get(k) != v:
                audit_failed.append(f"summary.{k}(got={summ.get(k)},exp={v})")

    tier1 = round(40.0 * (0.76 ** min(len(t1_failed), 16)), 2)
    tier2 = round(23.0 * (0.68 ** min(len(t2_coupled_failed), 16)) + 12.0 * (0.58 ** len(audit_failed)), 2)

    opt_ratio = max(0.0, min(1.0, (J_REF_WORST - true_obj) / (J_REF_WORST - J_STAR)))
    gate = 1.0 if (not t1_failed and not t2_coupled_failed) else 0.15 if not t1_failed else 0.0
    tier3 = round(25.0 * (opt_ratio ** 1.55) * gate, 2)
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
            "tier1": t1_failed[:12],
            "tier2": (t2_coupled_failed + audit_failed)[:12],
            "tier3": t3_notes,
        },
        "metrics": {
            "true_objective": true_obj,
            "j_star": J_STAR,
            "num_vehicles": num_vehicles,
            "total_distance": total_dist,
            "total_wait_min": total_wait,
            "total_charge_min": total_charge,
            "makespan_return_min": makespan_ret,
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


def _wrap_routes(compact_list: list[list[Any]], drift: bool = False) -> dict[str, Any]:
    routes = []
    for idx, (dep, stops_csv) in enumerate(compact_list, start=1):
        routes.append({
            "vehicle_id": f"V{idx:02d}",
            "depart_min": int(dep),
            "stops": stops_csv.split(","),
        })
    probe = score_payload({"routes": routes, "summary": {}})
    m = probe["metrics"]
    return {
        "routes": routes,
        "summary": {
            "num_vehicles": m["num_vehicles"],
            "total_distance": m["total_distance"],
            "total_wait_min": m["total_wait_min"],
            "total_charge_min": m["total_charge_min"],
            "makespan_return_min": m["makespan_return_min"],
            "reported_objective": m["true_objective"] + (250 if drift else 0),
        },
    }


def run_self_test() -> int:
    # Level 2: Champion solution (s2 = 100.0)
    champ_payload = _wrap_routes(CHAMPION_COMPACT)
    s2 = score_payload(champ_payload)

    # Level 1: Feasible baseline with unshifted depart_min = 0 (high wait cost -> feasible but ~75-80)
    unshifted_compact = [[0, stops_csv] for _, stops_csv in CHAMPION_COMPACT]
    s1 = score_payload(_wrap_routes(unshifted_compact))

    # Level 0: Draft exceeding 15-vehicle fleet cap + audit drift
    split_compact = []
    for dep, stops_csv in unshifted_compact:
        cust_only = [x for x in stops_csv.split(",") if x.startswith("C")]
        if len(cust_only) >= 8 and len(split_compact) + (len(unshifted_compact) - len(split_compact)) < 18:
            mid = len(cust_only) // 2
            split_compact.append([0, ",".join(cust_only[:mid])])
            split_compact.append([0, ",".join(cust_only[mid:])])
        else:
            split_compact.append([dep, stops_csv])
    s0 = score_payload(_wrap_routes(split_compact, drift=True))

    assert not s0["strict_pass"], f"s0 must fail strict_pass: {s0}"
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

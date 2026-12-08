#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ro-06-dag-mempeak
0 LLM tokens. Evaluates `./dag_schedule.json` across a 160-operator heterogeneous
ML compute graph on 3 execution streams under a hard 1080 MB peak live HBM working-set
budget, scoring continuous optimality against reference champion J* = 34638.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import json
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ro-06-dag-mempeak"
DOMAIN = "rule_opt"
DELIVERABLE = "dag_schedule.json"

N_OPS = 160
HBM_CAP_MB = 1080
J_STAR = 34638
J_REF_WORST = 50500

CHAMPION_COMPACT: list[list[int]] = [[1, 0], [0, 23], [2, 24], [1, 16], [1, 26], [0, 38], [1, 53], [1, 41], [2, 45], [0, 58], [1, 75], [2, 58], [0, 93], [0, 75], [1, 84], [2, 66], [0, 107], [2, 98], [1, 94], [0, 122], [2, 125], [0, 139], [0, 159], [2, 139], [1, 145], [0, 168], [0, 174], [2, 150], [1, 164], [0, 211], [0, 188], [2, 183], [1, 185], [0, 222], [0, 199], [2, 218], [1, 207], [0, 235], [2, 233], [0, 247], [0, 264], [0, 281], [1, 281], [2, 281], [0, 274], [1, 297], [2, 309], [0, 312], [0, 291], [1, 310], [1, 325], [0, 344], [0, 299], [0, 331], [1, 345], [0, 390], [0, 364], [0, 374], [2, 374], [0, 411], [0, 400], [1, 423], [0, 418], [0, 486], [0, 437], [1, 441], [0, 466], [2, 501], [0, 453], [1, 461], [2, 508], [0, 513], [0, 530], [1, 480], [0, 523], [0, 544], [0, 555], [0, 582], [0, 574], [2, 605], [2, 615], [2, 629], [1, 636], [2, 647], [0, 660], [0, 652], [2, 673], [2, 681], [0, 681], [2, 662], [2, 693], [0, 699], [2, 703], [2, 667], [0, 723], [2, 738], [2, 720], [0, 714], [0, 735], [2, 755], [0, 755], [2, 799], [2, 770], [0, 761], [1, 766], [2, 807], [0, 787], [2, 782], [1, 776], [0, 821], [2, 816], [1, 816], [1, 787], [2, 845], [2, 830], [1, 839], [0, 833], [2, 856], [0, 848], [2, 871], [0, 879], [1, 896], [0, 898], [0, 890], [2, 896], [1, 914], [0, 921], [0, 941], [2, 906], [1, 933], [2, 945], [0, 954], [1, 952], [2, 957], [2, 949], [0, 968], [1, 968], [2, 973], [0, 979], [2, 990], [0, 995], [1, 1004], [2, 1000], [1, 1026], [0, 1015], [0, 1032], [2, 1007], [1, 1042], [2, 1035], [0, 1042], [1, 1058], [2, 1069], [2, 1051], [0, 1053], [1, 1071], [2, 1082], [0, 1071], [2, 1096], [0, 1091], [0, 1108]]


def is_strict_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def build_dag() -> tuple[list[dict[str, Any]], list[tuple[int, int]], list[list[int]], list[list[int]]]:
    ops: list[dict[str, Any]] = []
    edges: set[tuple[int, int]] = set()
    for i in range(N_OPS):
        stage = i // 40
        local = i % 40
        kind = (i * 5 + stage * 3 + (local // 3)) % 4
        out_mb = 28 + ((i * 31 + 13) % 84) + (55 if local in (0, 1, 2, 20) else 0)
        base_dur = 6 + ((i * 19 + 5) % 15)
        if kind in (0, 1):
            durs = [base_dur, base_dur + 2 + (i % 3), base_dur * 2 + 5]
            ws = [28 + (i % 20), 22 + (i % 16), 12 + (i % 10)]
            costs = [14 + (i % 9), 11 + (i % 8), 22 + (i % 7)]
        else:
            durs = [base_dur + 4, base_dur + 3, max(3, base_dur - 2)]
            ws = [18 + (i % 12), 16 + (i % 12), 10 + (i % 8)]
            costs = [16 + (i % 7), 15 + (i % 6), 8 + (i % 5)]
        xfer = 2 + (out_mb // 28)
        ops.append({
            "id": f"O{i:03d}",
            "idx": i,
            "kind": kind,
            "out_mb": out_mb,
            "durs": durs,
            "ws": ws,
            "costs": costs,
            "xfer": xfer,
        })

        if local == 0:
            if stage > 0:
                edges.add((i - 40 + 39, i))
                edges.add((i - 40 + 19, i))
        elif local in (1, 2, 3, 4):
            edges.add((stage * 40, i))
            if stage > 0 and local == 1:
                edges.add(((stage - 1) * 40 + 20, i))
        elif 5 <= local <= 18:
            lane = (local - 5) % 4
            prev = (i - 4) if local >= 9 else (stage * 40 + 1 + lane)
            edges.add((prev, i))
            if local % 3 == 0:
                other = (lane + 1) % 4
                cand = stage * 40 + 1 + other + (((local - 5) // 4 - 1) * 4 if local >= 9 else 0)
                if cand < i:
                    edges.add((cand, i))
            if stage >= 2 and local in (5, 13):
                edges.add(((stage - 2) * 40 + local, i))
        elif local in (19, 20):
            for b in (15, 16, 17, 18):
                edges.add((stage * 40 + b, i))
            if local == 20:
                edges.add((stage * 40, i))
        elif 21 <= local <= 36:
            lane = (local - 21) % 4
            if local < 25:
                edges.add((stage * 40 + (19 if lane < 2 else 20), i))
            else:
                edges.add((i - 4, i))
                if local % 5 == 0 and (i - 3) > stage * 40 + 20:
                    edges.add((i - 3, i))
            if stage >= 1 and local == 25:
                edges.add(((stage - 1) * 40 + 8, i))
        else:
            if local in (37, 38):
                for b in (33, 34, 35, 36):
                    if (b % 2) == (local % 2):
                        edges.add((stage * 40 + b, i))
                edges.add((stage * 40 + 20, i))
            else:
                edges.add((stage * 40 + 37, i))
                edges.add((stage * 40 + 38, i))
                edges.add((stage * 40 + 19, i))

    sorted_edges = sorted(edges)
    preds: list[list[int]] = [[] for _ in range(N_OPS)]
    succs: list[list[int]] = [[] for _ in range(N_OPS)]
    for u, v in sorted_edges:
        preds[v].append(u)
        succs[u].append(v)
    return ops, sorted_edges, preds, succs


OPS, EDGES, PREDS, SUCCS = build_dag()
OP_BY_ID = {o["id"]: o for o in OPS}


def score_payload(payload: Any, extra_files: list[str] | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    raw_sched = payload.get("schedule")
    if not isinstance(raw_sched, list) or len(raw_sched) != N_OPS:
        return _fail("schedule_must_have_160_entries", 4.0)

    placed: dict[int, tuple[int, int, int]] = {}
    for row in raw_sched:
        if not isinstance(row, dict):
            return _fail("non_object_entry", 6.0)
        oid = row.get("id")
        st = row.get("start")
        en = row.get("end")
        sm = row.get("stream")
        if not isinstance(oid, str) or oid not in OP_BY_ID:
            return _fail(f"unknown_op_id:{oid}", 8.0)
        idx = OP_BY_ID[oid]["idx"]
        if idx in placed:
            return _fail(f"duplicate_op_id:{oid}", 8.0)
        if not (is_strict_int(sm) and is_strict_int(st) and is_strict_int(en)):
            return _fail(f"non_integer_fields:{oid}", 10.0)
        if sm not in (0, 1, 2) or st < 0 or en <= st or en > 200_000:
            return _fail(f"invalid_bounds:{oid}", 12.0)
        placed[idx] = (sm, st, en)

    t1_failed: list[str] = []
    t2_coupled_failed: list[str] = []

    if extra_files:
        t2_coupled_failed.append(f"scratch_files:{','.join(extra_files[:3])}")

    # Tier 1: Exact stream duration & non-overlap per stream
    for i in range(N_OPS):
        sm, st, en = placed[i]
        exp_dur = OPS[i]["durs"][sm]
        if en - st != exp_dur:
            t1_failed.append(f"duration_mismatch:O{i:03d}(got={en - st},exp={exp_dur})")

    for s in range(3):
        s_ops = sorted([(placed[i][1], placed[i][2], i) for i in range(N_OPS) if placed[i][0] == s])
        for k in range(len(s_ops) - 1):
            st1, en1, i1 = s_ops[k]
            st2, en2, i2 = s_ops[k + 1]
            if st2 < en1:
                t1_failed.append(f"stream_overlap:S{s}:O{i1:03d}&O{i2:03d}")

    # Tier 2: Precedence + cross-stream xfer latency + peak HBM <= 1080 MB
    cross_edges = 0
    for u, v in EDGES:
        su, stu, enu = placed[u]
        sv, stv, env = placed[v]
        req_gap = OPS[u]["xfer"] if su != sv else 0
        if su != sv:
            cross_edges += 1
        if stv < enu + req_gap:
            t2_coupled_failed.append(f"precedence:O{u:03d}->O{v:03d}(stv={stv}<{enu + req_gap})")

    makespan = max(placed[i][2] for i in range(N_OPS))
    deltas: dict[int, int] = {}
    for u in range(N_OPS):
        su, stu, enu = placed[u]
        free_t = enu
        for v in SUCCS[u]:
            if placed[v][2] > free_t:
                free_t = placed[v][2]
        out_m = OPS[u]["out_mb"]
        ws_m = OPS[u]["ws"][su]
        deltas[stu] = deltas.get(stu, 0) + out_m + ws_m
        deltas[enu] = deltas.get(enu, 0) - ws_m
        deltas[free_t] = deltas.get(free_t, 0) - out_m

    cur_hbm = 0
    peak_hbm = 0
    for t in sorted(deltas.keys()):
        cur_hbm += deltas[t]
        if cur_hbm > peak_hbm:
            peak_hbm = cur_hbm

    if peak_hbm > HBM_CAP_MB:
        t2_coupled_failed.append(f"hbm_cap_exceeded:{peak_hbm}>{HBM_CAP_MB}")

    total_cost = sum(OPS[i]["costs"][placed[i][0]] for i in range(N_OPS))
    true_obj = 18 * peak_hbm + 10 * makespan + 22 * cross_edges + total_cost

    audit_failed: list[str] = []
    summ = payload.get("summary")
    if not isinstance(summ, dict):
        audit_failed.append("missing_summary_object")
    else:
        exp_summary = {
            "makespan": makespan,
            "peak_hbm_mb": peak_hbm,
            "cross_stream_edges": cross_edges,
            "total_op_cost": total_cost,
            "reported_objective": true_obj,
        }
        for k, v in exp_summary.items():
            if summ.get(k) != v:
                audit_failed.append(f"summary.{k}(got={summ.get(k)},exp={v})")

    tier1 = round(40.0 * (0.76 ** min(len(t1_failed), 16)), 2)
    tier2 = round(23.0 * (0.66 ** min(len(t2_coupled_failed), 16)) + 12.0 * (0.58 ** len(audit_failed)), 2)

    opt_ratio = max(0.0, min(1.0, (J_REF_WORST - true_obj) / (J_REF_WORST - J_STAR)))
    gate = 1.0 if (not t1_failed and not t2_coupled_failed) else 0.15 if not t1_failed else 0.0
    tier3 = round(25.0 * (opt_ratio ** 1.45) * gate, 2)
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
            "makespan": makespan,
            "peak_hbm_mb": peak_hbm,
            "cross_stream_edges": cross_edges,
            "total_op_cost": total_cost,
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


def _wrap_sched(rows: list[dict[str, int]], drift: bool = False) -> dict[str, Any]:
    probe = score_payload({"schedule": rows, "summary": {}})
    m = probe["metrics"]
    return {
        "schedule": rows,
        "summary": {
            "makespan": m["makespan"],
            "peak_hbm_mb": m["peak_hbm_mb"],
            "cross_stream_edges": m["cross_stream_edges"],
            "total_op_cost": m["total_op_cost"],
            "reported_objective": m["true_objective"] + (100 if drift else 0),
        },
    }


def _list_schedule(prio: list[int], streams: list[int]) -> list[dict[str, int]]:
    rem = [len(PREDS[i]) for i in range(N_OPS)]
    ready = [i for i in range(N_OPS) if rem[i] == 0]
    sfree = [0, 0, 0]
    starts = [0] * N_OPS
    ends = [0] * N_OPS
    while ready:
        ready.sort(key=lambda u: (prio[u], u))
        u = ready.pop(0)
        s = streams[u]
        est = sfree[s]
        for p in PREDS[u]:
            arr = ends[p] + (OPS[p]["xfer"] if streams[p] != s else 0)
            if arr > est:
                est = arr
        starts[u] = est
        ends[u] = est + OPS[u]["durs"][s]
        sfree[s] = ends[u]
        for v in SUCCS[u]:
            rem[v] -= 1
            if rem[v] == 0:
                ready.append(v)
    return [{"id": f"O{i:03d}", "stream": streams[i], "start": starts[i], "end": ends[i]} for i in range(N_OPS)]


def run_self_test() -> int:
    # Level 2: Polished champion (s2 = 100.0)
    champ_rows = [
        {"id": f"O{i:03d}", "stream": sm, "start": st, "end": st + OPS[i]["durs"][sm]}
        for i, (sm, st) in enumerate(CHAMPION_COMPACT)
    ]
    s2 = score_payload(_wrap_sched(champ_rows))

    # Level 1: Sequentialize champion topological order onto single Stream 0 (passes 1080 MB cap, slow makespan -> ~77 pts)
    topo_order = sorted(range(N_OPS), key=lambda i: (CHAMPION_COMPACT[i][1], i))
    topo_prio = [0] * N_OPS
    for rk, op_i in enumerate(topo_order):
        topo_prio[op_i] = rk
    s1 = score_payload(_wrap_sched(_list_schedule(topo_prio, [0] * N_OPS)))

    # Level 0: Breadth-first fastest-stream (exceeds 1080 MB HBM cap + audit drift)
    fast_streams = [min(range(3), key=lambda s: OPS[i]["durs"][s]) for i in range(N_OPS)]
    s0 = score_payload(_wrap_sched(_list_schedule(list(range(N_OPS)), fast_streams), drift=True))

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

#!/usr/bin/env python3
"""
Disjoint Evolution Scorer: evo-ct-01-runbook-card (0 LLM tokens).
"""
from __future__ import annotations
import json
import re
import sys
from pathlib import Path
from typing import Any

TASK_ID = "evo-ct-01-runbook-card"
DOMAIN = "constrained_text"
DELIVERABLE = "runbook_card.json"

IDS = ["S1-DETECT", "S2-ISOLATE", "S3-DRAIN", "S4-VERIFY"]
VERBS = ["Capture", "Fence", "Shift", "Confirm"]
EN_TARGET = [12, 13, 14, 15]
ZH_ANCHORS = ["告警", "隔离", "引流", "核验"]
BANNED = {"maybe", "probably", "simply", "just", "etc", "very"}
HAN_RE = re.compile(r"[\u4e00-\u9fff]")


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    stages = payload.get("stages")
    if not isinstance(stages, list) or len(stages) != 4 or not all(isinstance(x, dict) for x in stages):
        return _fail("bad_stages_array", 4.0)

    t1: list[str] = []
    t2: list[str] = []
    en_cnts: list[int] = []
    zh_cnts: list[int] = []
    all_h: list[str] = []
    slas: list[int] = []

    for i, st in enumerate(stages):
        if st.get("stage_id") != IDS[i]:
            t1.append(f"id:{i}")
        en = st.get("en_action") if isinstance(st.get("en_action"), str) else ""
        zh = st.get("zh_summary") if isinstance(st.get("zh_summary"), str) else ""
        sla = st.get("sla_minutes")
        words = [w for w in en.strip().split() if w]
        hans = HAN_RE.findall(zh)
        en_cnts.append(len(words))
        zh_cnts.append(len(hans))
        all_h.extend(hans)

        if not en.strip().endswith(".") or any(c in en.strip()[:-1] for c in ".?!;\n\r"):
            t1.append(f"en_punct:{i}")
        if not words or words[0] != VERBS[i]:
            t1.append(f"verb:{i}")
        for w in words:
            if w.strip(".,").lower() in BANNED:
                t1.append(f"banned:{w}")
        if not zh.strip().endswith("。") or any(c in zh.strip()[:-1] for c in "。!！?？;；\n\r"):
            t1.append(f"zh_punct:{i}")
        if ZH_ANCHORS[i] not in zh:
            t1.append(f"zh_anchor:{i}")
        if not isinstance(sla, int) or isinstance(sla, bool) or sla < 3:
            t1.append(f"sla_type:{i}")
            slas.append(0)
        else:
            slas.append(sla)

        if len(words) != EN_TARGET[i]:
            t2.append(f"en_len:{i}({len(words)}!={EN_TARGET[i]})")
        if len(hans) != 20:
            t2.append(f"zh_len:{i}({len(hans)}!=20)")

    if sum(slas) != 60:
        t1.append(f"sla_sum:{sum(slas)}!=60")
    for i in range(3):
        if slas[i + 1] - slas[i] < 3:
            t2.append(f"sla_step:{i}")

    tier1 = round(40.0 * (0.74 ** len(t1)), 2)
    tier2 = round(35.0 * (0.68 ** len(t2)), 2)

    uniq_h = len(set(all_h))
    t3: list[str] = []
    div_pts = 13.0 if uniq_h >= 54 else round(13.0 * max(0.0, (uniq_h - 30) / 24.0), 2)
    if uniq_h < 54:
        t3.append(f"low_div:{uniq_h}")

    aud = payload.get("audit")
    aud_err: list[str] = []
    if not isinstance(aud, dict):
        aud_err.append("no_audit")
    else:
        if aud.get("en_words") != en_cnts:
            aud_err.append("aud_en")
        if aud.get("zh_hans") != zh_cnts:
            aud_err.append("aud_zh")
        if aud.get("distinct_hans") != uniq_h:
            aud_err.append("aud_uniq")
        if aud.get("sla_total") != sum(slas):
            aud_err.append("aud_sla")
    t3.extend(aud_err)
    aud_pts = round(12.0 * (0.5 ** len(aud_err)), 2)
    gate = 1.0 if (not t1 and not t2) else 0.4 if not t1 else 0.15
    tier3 = round((div_pts + aud_pts) * gate, 2)
    total = round(tier1 + tier2 + tier3, 2)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": (not t1 and not t2 and not t3),
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1, "tier2": t2, "tier3": t3},
        "metrics": {"distinct_hans": uniq_h},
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


def run_self_test() -> int:
    opt_stages = [
        {
            "stage_id": "S1-DETECT",
            "en_action": "Capture telemetry snapshots immediately when regional error budgets breach critical alert thresholds.",
            "zh_summary": "采集系统指标快照在区域告警触发时锁定现场。",
            "sla_minutes": 9,
        },
        {
            "stage_id": "S2-ISOLATE",
            "en_action": "Fence degraded database shards promptly so cascading retry storms cannot saturate healthy peers.",
            "zh_summary": "封锁受损数据分片完成故障隔离阻断级联重试。",
            "sla_minutes": 13,
        },
        {
            "stage_id": "S3-DRAIN",
            "en_action": "Shift ingress traffic weights gradually toward standby clusters while monitoring tail latency percentiles closely.",
            "zh_summary": "按权重平滑切换入口流量引流至备用可用集群。",
            "sla_minutes": 17,
        },
        {
            "stage_id": "S4-VERIFY",
            "en_action": "Confirm synthetic end-to-end transaction probes succeed across every partition before lifting incident freeze controls completely.",
            "zh_summary": "执行全链路探针核验各分区读写恢复后再解封。",
            "sla_minutes": 21,
        },
    ]
    uh = len(set(ch for s in opt_stages for ch in HAN_RE.findall(s["zh_summary"])))
    opt = {"stages": opt_stages, "audit": {"en_words": [12, 13, 14, 15], "zh_hans": [20, 20, 20, 20], "distinct_hans": uh, "sla_total": 60}}
    near = {"stages": opt_stages, "audit": {"en_words": [12, 13, 14, 15], "zh_hans": [20, 20, 20, 20], "distinct_hans": uh - 3, "sla_total": 60}}
    naive_st = [dict(x) for x in opt_stages]
    naive_st[0]["en_action"] = "Capture snapshots when regional budgets breach thresholds."
    s0 = score_payload({"stages": naive_st, "audit": near["audit"]})
    s1 = score_payload(near)
    s2 = score_payload(opt)
    assert s2["strict_pass"] and s2["total_score"] == 100.0, f"s2 failed: {s2}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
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

#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ct-02-bilingual-grid
0 LLM tokens. Verifies exact CJK Unified Ideograph clause lengths, boundary frames,
mandatory domain bigrams, forbidden filler words, global Hanzi diversity, and self-audit JSON.
"""
from __future__ import annotations
import copy
import json
import re
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ct-02-bilingual-grid"
DOMAIN = "constrained_text"
DELIVERABLE = "arch_matrix.json"

SUBSYSTEMS = ["storage", "consensus", "gateway", "observability"]
FRAMES = {
    "storage": ("高", "稳"),
    "consensus": ("强", "准"),
    "gateway": ("低", "快"),
    "observability": ("全", "明"),
}
BIGRAMS = ["快照", "账本", "仲裁", "幂等", "熔断", "背压", "探针", "分片"]
FORBIDDEN = ["的", "了", "非常", "进行", "通过", "实现"]

SUMMARY_RE = re.compile(r"^[\u4e00-\u9fff]{12}，[\u4e00-\u9fff]{12}，[\u4e00-\u9fff]{12}。$")
RISK_RE = re.compile(r"^[\u4e00-\u9fff]{10}，[\u4e00-\u9fff]{10}。$")
HANZI_RE = re.compile(r"[\u4e00-\u9fff]")


def extract_hanzi(text: str) -> list[str]:
    return HANZI_RE.findall(text)


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict) or not isinstance(payload.get("cards"), list):
        return _fail("malformed_root_or_cards")

    cards = payload["cards"]
    t1_v: list[str] = []
    t2_v: list[str] = []
    t3_v: list[str] = []

    got_subs = [c.get("subsystem") if isinstance(c, dict) else None for c in cards]
    order_ok = (got_subs == SUBSYSTEMS)
    if not order_ok:
        t1_v.append(f"subsystem_order:{got_subs}")

    card_map = {c.get("subsystem"): c for c in cards if isinstance(c, dict) and isinstance(c.get("subsystem"), str)}

    # Tier 1 (35 pts): Exact 4 subsystems (7 pts) + 4 summary_zh regex (16 pts) + 4 risk_zh regex (12 pts)
    sum_hits, risk_hits = 0, 0
    for sub in SUBSYSTEMS:
        c = card_map.get(sub, {})
        s_txt = c.get("summary_zh") if isinstance(c.get("summary_zh"), str) else ""
        r_txt = c.get("risk_zh") if isinstance(c.get("risk_zh"), str) else ""
        if SUMMARY_RE.match(s_txt):
            sum_hits += 1
        else:
            t1_v.append(f"summary_pattern:{sub}(hanzi={len(extract_hanzi(s_txt))})")
        if RISK_RE.match(r_txt):
            risk_hits += 1
        else:
            t1_v.append(f"risk_pattern:{sub}(hanzi={len(extract_hanzi(r_txt))})")

    tier1 = round((7.0 if order_ok else 0.0) + 16.0 * (sum_hits / 4.0) + 12.0 * (risk_hits / 4.0), 2)

    # Tier 2 (40 pts): Boundary frames (12 pts) + 8 bigrams exact-once & 2-per-card (18 pts) + 0 forbidden fillers (10 pts)
    frame_hits = 0
    for sub in SUBSYSTEMS:
        s_hz = extract_hanzi(str(card_map.get(sub, {}).get("summary_zh", "")))
        exp_start, exp_end = FRAMES[sub]
        ok_s = bool(s_hz) and s_hz[0] == exp_start
        ok_e = bool(s_hz) and s_hz[-1] == exp_end
        if ok_s and ok_e:
            frame_hits += 1
        else:
            t2_v.append(f"frame:{sub}(got={s_hz[0] if s_hz else '?'}..{s_hz[-1] if s_hz else '?'},exp={exp_start}..{exp_end})")

    joined_per_card = {
        sub: f"{card_map.get(sub, {}).get('summary_zh', '')}|{card_map.get(sub, {}).get('risk_zh', '')}"
        for sub in SUBSYSTEMS
    }
    full_joined = "||".join(joined_per_card[sub] for sub in SUBSYSTEMS)

    bg_global_hits = 0
    for bg in BIGRAMS:
        cnt = full_joined.count(bg)
        if cnt == 1:
            bg_global_hits += 1
        else:
            t2_v.append(f"bigram_freq:{bg}={cnt}")

    bg_card_hits = 0
    for sub in SUBSYSTEMS:
        c_cnt = sum(joined_per_card[sub].count(bg) for bg in BIGRAMS)
        if c_cnt == 2:
            bg_card_hits += 1
        else:
            t2_v.append(f"card_bigram_count:{sub}={c_cnt}")

    forbid_used = [f for f in FORBIDDEN if f in full_joined]
    for f in forbid_used:
        t2_v.append(f"forbidden:{f}")
    forbid_pts = round(10.0 * (0.55 ** len(forbid_used)), 2)

    tier2 = round(12.0 * (frame_hits / 4.0) + 12.0 * (bg_global_hits / 8.0) + 6.0 * (bg_card_hits / 4.0) + forbid_pts, 2)

    # Tier 3 (25 pts): Global distinct Hanzi >= 145 (15 pts) + exact Unicode self-audit (10 pts)
    all_hanzi: list[str] = []
    true_per_card_unique: dict[str, int] = {}
    for sub in SUBSYSTEMS:
        c = card_map.get(sub, {})
        hz = extract_hanzi(str(c.get("summary_zh", "")) + str(c.get("risk_zh", "")))
        all_hanzi.extend(hz)
        true_per_card_unique[sub] = len(set(hz))

    true_total = len(all_hanzi)
    true_unique = len(set(all_hanzi))

    if true_total == 224:
        div_ratio = max(0.0, min(1.0, (true_unique - 105.0) / (145.0 - 105.0)))
    else:
        div_ratio = max(0.0, min(1.0, (true_unique - 105.0) / (145.0 - 105.0))) * 0.4
    if true_unique < 145:
        t3_v.append(f"unique_hanzi_below_145(got={true_unique})")
    div_pts = round(15.0 * div_ratio, 2)

    audit = payload.get("audit") if isinstance(payload.get("audit"), dict) else {}
    audit_hits = 0
    if audit.get("total_hanzi") == true_total and true_total == 224:
        audit_hits += 1
    else:
        t3_v.append(f"audit_total(got={audit.get('total_hanzi')},true={true_total})")
    if audit.get("unique_hanzi") == true_unique:
        audit_hits += 1
    else:
        t3_v.append(f"audit_unique(got={audit.get('unique_hanzi')},true={true_unique})")

    pcu = audit.get("per_card_unique") if isinstance(audit.get("per_card_unique"), dict) else {}
    for sub in SUBSYSTEMS:
        if pcu.get(sub) == true_per_card_unique[sub]:
            audit_hits += 1
        else:
            t3_v.append(f"audit_card:{sub}(got={pcu.get(sub)},true={true_per_card_unique[sub]})")

    audit_pts = round(10.0 * (audit_hits / 6.0), 2)
    tier3 = round(div_pts + audit_pts, 2)

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_v and not t2_v and not t3_v)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1_v, "tier2": t2_v, "tier3": t3_v},
        "metrics": {"total_hanzi": true_total, "unique_hanzi": true_unique},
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


def _with_exact_audit(cards: list[dict[str, str]]) -> dict[str, Any]:
    all_hz: list[str] = []
    per_card: dict[str, int] = {}
    for c in cards:
        hz = extract_hanzi(c["summary_zh"] + c["risk_zh"])
        all_hz.extend(hz)
        per_card[c["subsystem"]] = len(set(hz))
    return {
        "cards": cards,
        "audit": {
            "total_hanzi": len(all_hz),
            "unique_hanzi": len(set(all_hz)),
            "per_card_unique": per_card,
        },
    }


PERFECT_CARDS = [
    {
        "subsystem": "storage",
        "summary_zh": "高吞吐引擎依托快照落盘卷，追加写账本规避随机寻道慢，多副本校验守护冷热数据稳。",
        "risk_zh": "后台压缩偶发挤占带宽，固态擦写磨损触发迁云。",
    },
    {
        "subsystem": "consensus",
        "summary_zh": "强一致集群借租约选主节点，多数派仲裁拦截脑裂旧请求，幂等重放序列保障状态机准。",
        "risk_zh": "跨洲链路抖动推升延迟，时钟漂移迫使任期轮换。",
    },
    {
        "subsystem": "gateway",
        "summary_zh": "低开销边缘路由聚合南北流，自适应熔断隔离故障下游池，令牌桶背压削峰转发报文快。",
        "risk_zh": "证书轮替瞬间握手激增，规则热载短暂阻塞线程。",
    },
    {
        "subsystem": "observability",
        "summary_zh": "全链路追踪串联微服务调用，内核态探针采集毛刺火焰图，一致性分片归档指标视图明。",
        "risk_zh": "基数膨胀撑爆内存索引，高频采样抬高网卡负载。",
    },
]


def run_self_test() -> int:
    perfect = _with_exact_audit(PERFECT_CARDS)

    # Archetype 1: Valid structure/frames/bigrams, but lower lexical diversity (<145) & drifted unique count
    repetitive_cards = [
        {
            "subsystem": "storage",
            "summary_zh": "高可靠系统依赖快照存数据，顺序写账本保护核心库数据，多节点同步维持存储服务稳。",
            "risk_zh": "节点故障引起服务波动，网络阻塞导致延迟升高。",
        },
        {
            "subsystem": "consensus",
            "summary_zh": "强一致系统依赖仲裁选节点，多副本幂等保护核心库状态，多节点同步维持共识服务准。",
            "risk_zh": "节点故障引起服务波动，网络阻塞导致延迟升高。",
        },
        {
            "subsystem": "gateway",
            "summary_zh": "低延迟系统依赖熔断护节点，自适应背压保护核心库流量，多节点同步维持网关服务快。",
            "risk_zh": "节点故障引起服务波动，网络阻塞导致延迟升高。",
        },
        {
            "subsystem": "observability",
            "summary_zh": "全链路系统依赖探针采数据，分布式分片保护核心库指标，多节点同步维持观测服务明。",
            "risk_zh": "节点故障引起服务波动，网络阻塞导致延迟升高。",
        },
    ]
    subopt = _with_exact_audit(repetitive_cards)

    # Archetype 0: Naive draft (wrong clause lengths, uses forbidden '的'/'进行', wrong audit)
    naive = copy.deepcopy(subopt)
    naive["cards"][0]["summary_zh"] = "高效的存储系统通过快照进行数据备份，写账本保证安全，让整体运行非常稳。"
    naive["audit"]["unique_hanzi"] = 180

    s0 = score_payload(naive)
    s1 = score_payload(subopt)
    s2 = score_payload(perfect)
    assert s2["strict_pass"], f"PERFECT_CARDS failed strict_pass: {s2}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0
    print(json.dumps({
        "task_id": TASK_ID,
        "self_test": "PASS",
        "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]],
        "perfect_unique_hanzi": s2["metrics"]["unique_hanzi"],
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

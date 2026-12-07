#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ct-03-rfc-adr-digest
0 LLM tokens. Evaluates `./adr_digest.json` across exact bilingual word/Han counts,
exclusive keyword placement, risk staircase sum=100, lexical diversity, and self-audit parity.

Usage:
  python score.py <workspace_dir_or_json_file>
  python score.py --self-test
"""
from __future__ import annotations
import json
import re
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ct-03-rfc-adr-digest"
DOMAIN = "constrained_text"
DELIVERABLE = "adr_digest.json"

EXPECTED_IDS = ["ADR-1", "ADR-2", "ADR-3", "ADR-4", "ADR-5"]
TARGET_EN_WORDS = [14, 15, 16, 15, 16]
TARGET_ZH_HAN = 24
EN_KEYWORDS = ["outbox", "idempotency", "watermark", "backpressure", "tombstone"]
ZH_KEYWORDS = ["事务", "幂等", "水位", "背压", "墓碑"]
FORBIDDEN_EN = {"maybe", "probably", "simply", "basically", "etc", "very", "just"}
HAN_RE = re.compile(r"[\u4e00-\u9fff]")
WORD_CLEAN_RE = re.compile(r"^[^A-Za-z0-9]+|[^A-Za-z0-9]+$")


def extract_en_words(s: str) -> list[str]:
    return [t for t in s.strip().split() if t]


def extract_clean_lower(s: str) -> list[str]:
    return [WORD_CLEAN_RE.sub("", t).lower() for t in extract_en_words(s) if WORD_CLEAN_RE.sub("", t)]


def extract_han(s: str) -> list[str]:
    return HAN_RE.findall(s)


def score_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        return _fail("root_not_object", 0.0)
    clauses = payload.get("clauses")
    if not isinstance(clauses, list) or len(clauses) != 5:
        return _fail("clauses_must_have_5_items", 5.0)
    if not all(isinstance(c, dict) for c in clauses):
        return _fail("clause_not_object", 5.0)

    # Tier 1 (40 pts): IDs, punctuation framing, required keywords present, risk weights valid & sum=100
    t1_failed: list[str] = []
    en_word_counts: list[int] = []
    zh_han_counts: list[int] = []
    all_han: list[str] = []
    risks: list[int] = []
    clean_tokens_per_clause: list[list[str]] = []

    for i, c in enumerate(clauses):
        cid = c.get("id")
        if cid != EXPECTED_IDS[i]:
            t1_failed.append(f"id_mismatch:{i}:{cid}")
        en = c.get("en_rule")
        zh = c.get("zh_rule")
        rw = c.get("risk_weight")

        if not isinstance(en, str) or not en.strip():
            t1_failed.append(f"missing_en:{i}")
            en = ""
        else:
            en_s = en.strip()
            if not en_s.endswith(".") or any(ch in en_s[:-1] for ch in ".?!;\n\r"):
                t1_failed.append(f"en_punct:{EXPECTED_IDS[i]}")

        if not isinstance(zh, str) or not zh.strip():
            t1_failed.append(f"missing_zh:{i}")
            zh = ""
        else:
            zh_s = zh.strip()
            if not zh_s.endswith("。") or any(ch in zh_s[:-1] for ch in "。!！?？;；\n\r"):
                t1_failed.append(f"zh_punct:{EXPECTED_IDS[i]}")

        words = extract_en_words(en)
        clean_low = extract_clean_lower(en)
        hans = extract_han(zh)
        en_word_counts.append(len(words))
        zh_han_counts.append(len(hans))
        all_han.extend(hans)
        clean_tokens_per_clause.append(clean_low)

        if EN_KEYWORDS[i] not in clean_low:
            t1_failed.append(f"missing_en_kw:{EXPECTED_IDS[i]}:{EN_KEYWORDS[i]}")
        if ZH_KEYWORDS[i] not in zh:
            t1_failed.append(f"missing_zh_kw:{EXPECTED_IDS[i]}:{ZH_KEYWORDS[i]}")
        for bad in FORBIDDEN_EN.intersection(clean_low):
            t1_failed.append(f"forbidden_word:{EXPECTED_IDS[i]}:{bad}")

        if not isinstance(rw, int) or isinstance(rw, bool) or rw < 10:
            t1_failed.append(f"invalid_risk:{EXPECTED_IDS[i]}:{rw}")
            risks.append(0)
        else:
            risks.append(rw)

    if sum(risks) != 100:
        t1_failed.append(f"risk_sum:{sum(risks)}!=100")

    tier1 = round(40.0 * (0.74 ** len(t1_failed)), 2)

    # Tier 2 (35 pts): Exact per-clause EN word counts, exact 24 ZH Han chars, risk staircase >= 3, exclusive keywords
    t2_failed: list[str] = []
    for i in range(5):
        if en_word_counts[i] != TARGET_EN_WORDS[i]:
            t2_failed.append(f"en_words:{EXPECTED_IDS[i]}(got={en_word_counts[i]},exp={TARGET_EN_WORDS[i]})")
        if zh_han_counts[i] != TARGET_ZH_HAN:
            t2_failed.append(f"zh_han:{EXPECTED_IDS[i]}(got={zh_han_counts[i]},exp={TARGET_ZH_HAN})")
        for j, kw in enumerate(EN_KEYWORDS):
            if j != i and kw in clean_tokens_per_clause[i]:
                t2_failed.append(f"non_exclusive_kw:{kw}_in_{EXPECTED_IDS[i]}")

    for i in range(4):
        if risks[i] - risks[i + 1] < 3:
            t2_failed.append(f"risk_step:{EXPECTED_IDS[i]}({risks[i]})->{EXPECTED_IDS[i+1]}({risks[i+1]})")

    tier2 = round(35.0 * (0.68 ** len(t2_failed)), 2)

    # Tier 3 (25 pts): Lexical diversity (>= 68 distinct Han chars -> 13 pts) + exact self_audit parity (12 pts)
    distinct_han = len(set(all_han))
    t3_failed: list[str] = []
    if distinct_han >= 68:
        div_pts = 13.0
    else:
        t3_failed.append(f"low_han_diversity:{distinct_han}<68")
        div_pts = round(13.0 * max(0.0, (distinct_han - 35) / 33.0), 2)

    audit = payload.get("self_audit")
    audit_errs: list[str] = []
    if not isinstance(audit, dict):
        audit_errs.append("missing_self_audit")
    else:
        if audit.get("en_word_counts") != en_word_counts:
            audit_errs.append(f"audit_en_words(got={audit.get('en_word_counts')},true={en_word_counts})")
        if audit.get("zh_han_counts") != zh_han_counts:
            audit_errs.append(f"audit_zh_han(got={audit.get('zh_han_counts')},true={zh_han_counts})")
        if audit.get("distinct_zh_han_total") != distinct_han:
            audit_errs.append(f"audit_distinct_han(got={audit.get('distinct_zh_han_total')},true={distinct_han})")
        if audit.get("risk_sum") != sum(risks):
            audit_errs.append(f"audit_risk_sum(got={audit.get('risk_sum')},true={sum(risks)})")

    audit_pts = round(12.0 * (0.5 ** len(audit_errs)), 2)
    t3_failed.extend(audit_errs)

    gate = 1.0 if (not t1_failed and not t2_failed) else 0.45 if not t1_failed else 0.2
    tier3 = round((div_pts + audit_pts) * gate, 2)

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_failed and not t2_failed and not t3_failed)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1_failed, "tier2": t2_failed, "tier3": t3_failed},
        "metrics": {
            "en_word_counts": en_word_counts,
            "zh_han_counts": zh_han_counts,
            "distinct_zh_han_total": distinct_han,
            "risk_sum": sum(risks),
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


def run_self_test() -> int:
    opt_clauses = [
        {
            "id": "ADR-1",
            "en_rule": "Commit domain mutations and outbox records atomically inside one database transaction avoiding dual writes.",
            "zh_rule": "业务变更与本地事务发件箱同库原子提交杜绝双写偏差。",
            "risk_weight": 28,
        },
        {
            "id": "ADR-2",
            "en_rule": "Downstream consumers enforce strict idempotency using monotonic sequence keys before applying any ledger side effects.",
            "zh_rule": "下游消费端依据单调序列键执行严格幂等校验防止重算。",
            "risk_weight": 24,
        },
        {
            "id": "ADR-3",
            "en_rule": "Replication connectors advance high watermark offsets only after durable broker quorum acknowledgments confirm complete partition persistence.",
            "zh_rule": "变更捕获连接器仅在消息集群持久化确认后推进水位线。",
            "risk_weight": 20,
        },
        {
            "id": "ADR-4",
            "en_rule": "Adaptive credit throttling applies deterministic backpressure whenever consumer lag exceeds configured memory buffer safety thresholds.",
            "zh_rule": "消费积压超出内存阈值时立即启用动态配额与背压限流。",
            "risk_weight": 16,
        },
        {
            "id": "ADR-5",
            "en_rule": "Compaction workers emit explicit tombstone markers after retention windows expire so replicas purge obsolete state cleanly.",
            "zh_rule": "归档协程在保留期届满后写入显式墓碑标记清理旧副本。",
            "risk_weight": 12,
        },
    ]
    all_h = [ch for c in opt_clauses for ch in extract_han(c["zh_rule"])]
    opt_doc = {
        "title": "Transactional Outbox CDC Migration Digest",
        "clauses": opt_clauses,
        "self_audit": {
            "en_word_counts": [14, 15, 16, 15, 16],
            "zh_han_counts": [24, 24, 24, 24, 24],
            "distinct_zh_han_total": len(set(all_h)),
            "risk_sum": 100,
        },
    }

    # Archetype 0 (naive single-turn draft): word/Han count drift + risk step violation + wrong self_audit
    naive_clauses = [dict(c) for c in opt_clauses]
    naive_clauses[0]["en_rule"] = "Commit mutations and outbox records inside one transaction."
    naive_clauses[1]["zh_rule"] = "下游消费端执行严格幂等校验防止重复记账。"
    naive_clauses[3]["risk_weight"] = 14
    naive_clauses[4]["risk_weight"] = 14
    s0 = score_payload({
        "title": "Draft",
        "clauses": naive_clauses,
        "self_audit": {"en_word_counts": [14, 15, 16, 15, 16], "zh_han_counts": [24, 24, 24, 24, 24], "distinct_zh_han_total": 70, "risk_sum": 100},
    })

    # Archetype 1 (near-complete draft): exact counts & risk staircase, but 1 drifted distinct_zh_han_total in self_audit
    near_doc = {
        "title": "Transactional Outbox CDC Migration Digest",
        "clauses": opt_clauses,
        "self_audit": {
            "en_word_counts": [14, 15, 16, 15, 16],
            "zh_han_counts": [24, 24, 24, 24, 24],
            "distinct_zh_han_total": len(set(all_h)) - 2,
            "risk_sum": 100,
        },
    }
    s1 = score_payload(near_doc)
    s2 = score_payload(opt_doc)

    assert s2["strict_pass"] and s2["total_score"] == 100.0, f"s2 failed: {s2}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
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

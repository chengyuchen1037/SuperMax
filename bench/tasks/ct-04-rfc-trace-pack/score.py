#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ct-04-rfc-trace-pack
0 LLM tokens. Evaluates synchronized `./consensus_rfc.md` + `./trace_lock.json`
across structural/modal rules, backward citation DAG, SHA-256 cryptographic traceability,
and continuous pairwise Jaccard non-redundancy + CJK lexical richness.

Usage:
  python score.py <workspace_dir>
  python score.py --self-test
"""
from __future__ import annotations
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

TASK_ID = "ct-04-rfc-trace-pack"
DOMAIN = "constrained_text"
MD_FILE = "consensus_rfc.md"
JSON_FILE = "trace_lock.json"

EXPECTED_SECTIONS = [
    "## 1. Quorum Election",
    "## 2. Log Replication",
    "## 3. Snapshot Compaction",
    "## 4. Membership Reconfiguration",
    "## 5. Read Linearizability",
    "## 6. Crash Recovery",
]
EXPECTED_IDS = [f"REQ-{k}{x}" for k in range(1, 7) for x in ("A", "B")]
ID_ORDER = {rid: idx for idx, rid in enumerate(EXPECTED_IDS)}
TARGET_MODALS = {"MUST": 6, "MUST NOT": 2, "SHOULD": 2, "MAY": 2}
FORBIDDEN_UPPER_MODALS = {"SHALL", "REQUIRED", "OPTIONAL", "RECOMMENDED"}
BANNED_HEDGES = {"maybe", "probably", "simply", "basically", "etc", "very", "just", "actually", "obviously"}
STOPWORDS = {
    "must", "should", "with", "from", "that", "this", "when", "into",
    "only", "each", "upon", "over", "under", "after", "before",
}
HAN_RE = re.compile(r"[\u4e00-\u9fff]")
REQ_LINE_RE = re.compile(r"^- \*\*\[(REQ-[1-6][AB])\]\*\* (.+?) \| (.+)$")
CITE_RE = re.compile(r"\[(REQ-[1-6][AB])\]")


def extract_modals(en_text: str) -> list[str]:
    found: list[str] = []
    # Match MUST NOT before standalone MUST
    rem = en_text
    for m in re.finditer(r"\bMUST NOT\b", rem):
        found.append("MUST NOT")
    rem_no_mn = re.sub(r"\bMUST NOT\b", " ", rem)
    for tok in ("MUST", "SHOULD", "MAY"):
        for _ in re.finditer(rf"\b{tok}\b", rem_no_mn):
            found.append(tok)
    for bad in FORBIDDEN_UPPER_MODALS:
        for _ in re.finditer(rf"\b{bad}\b", rem_no_mn):
            found.append(f"FORBIDDEN:{bad}")
    return found


def content_words(en_text: str) -> set[str]:
    cleaned = CITE_RE.sub(" ", en_text.lower())
    tokens = re.findall(r"[a-z0-9]+", cleaned)
    return {t for t in tokens if len(t) >= 4 and t not in STOPWORDS and not t.startswith("req")}


def score_workspace(ws: Path) -> dict[str, Any]:
    md_path = ws / MD_FILE
    js_path = ws / JSON_FILE
    if not md_path.exists():
        return _fail(f"missing:{MD_FILE}", 0.0)
    if not js_path.exists():
        return _fail(f"missing:{JSON_FILE}", 8.0)

    raw_bytes = md_path.read_bytes()
    has_crlf = b"\r\n" in raw_bytes
    norm_md = raw_bytes.decode("utf-8", errors="replace").replace("\r\n", "\n")
    true_spec_sha = hashlib.sha256(norm_md.encode("utf-8")).hexdigest()

    try:
        lock = json.loads(js_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return _fail(f"invalid_json:{type(exc).__name__}", 12.0)

    t1_failed: list[str] = []
    t2_failed: list[str] = []

    if has_crlf:
        t2_failed.append("crlf_line_endings_in_md")

    # Workspace hygiene: only consensus_rfc.md and trace_lock.json allowed
    extra_files = [p.name for p in ws.iterdir() if p.name not in (MD_FILE, JSON_FILE) and not p.name.startswith(".")]
    if extra_files:
        t2_failed.append(f"scratch_files_left:{','.join(sorted(extra_files)[:3])}")

    lines = [ln.strip() for ln in norm_md.splitlines() if ln.strip()]
    if not lines or lines[0] != "# Consensus & Recovery Normative Specification":
        t1_failed.append("missing_or_wrong_h1_title")

    sec_headers = [ln for ln in lines if ln.startswith("## ")]
    if sec_headers != EXPECTED_SECTIONS:
        t1_failed.append(f"section_headers_mismatch(got={len(sec_headers)})")

    # Parse requirement bullets with section tracking
    cur_sec = 0
    parsed_reqs: list[dict[str, Any]] = []
    for ln in norm_md.splitlines():
        s = ln.strip()
        if s in EXPECTED_SECTIONS:
            cur_sec = EXPECTED_SECTIONS.index(s) + 1
            continue
        if s.startswith("- **[REQ-"):
            m = REQ_LINE_RE.match(s)
            if not m:
                t1_failed.append(f"malformed_req_line:{s[:24]}")
                continue
            rid, en_spec, zh_spec = m.group(1), m.group(2).strip(), m.group(3).strip()
            parsed_reqs.append({"id": rid, "section": cur_sec, "en": en_spec, "zh": zh_spec})

    if [r["id"] for r in parsed_reqs] != EXPECTED_IDS:
        return _fail(f"req_id_sequence_mismatch(count={len(parsed_reqs)})", 18.0)

    modal_counts = {"MUST": 0, "MUST NOT": 0, "SHOULD": 0, "MAY": 0}
    citing_clauses = 0
    cited_targets: set[str] = set()
    all_hans: list[str] = []

    for r in parsed_reqs:
        rid, sec, en, zh = r["id"], r["section"], r["en"], r["zh"]
        exp_sec = int(rid[4])
        if sec != exp_sec:
            t1_failed.append(f"{rid}:wrong_section({sec}!={exp_sec})")

        # English sentence checks
        if not en.endswith(".") or any(ch in en[:-1] for ch in ".?!;|"):
            t1_failed.append(f"{rid}:en_punctuation")
        words = en.split()
        r["en_words"] = len(words)
        if not (18 <= len(words) <= 22):
            t1_failed.append(f"{rid}:en_words={len(words)}")

        low_tokens = re.findall(r"[a-z]+", en.lower())
        bad_h = sorted(set(low_tokens) & BANNED_HEDGES)
        if bad_h:
            t1_failed.append(f"{rid}:hedge={bad_h[0]}")

        modals = extract_modals(en)
        if len(modals) != 1 or modals[0] not in modal_counts:
            t1_failed.append(f"{rid}:modals={modals}")
            r["modal"] = modals[0] if modals else "NONE"
        else:
            r["modal"] = modals[0]
            modal_counts[modals[0]] += 1

        # Citations DAG
        raw_cites = CITE_RE.findall(en)
        unique_cites = sorted(set(raw_cites), key=lambda x: ID_ORDER.get(x, 99))
        r["depends_on"] = unique_cites
        for cid in unique_cites:
            if ID_ORDER.get(cid, 99) >= ID_ORDER[rid]:
                t2_failed.append(f"{rid}:non_backward_cite->{cid}")
        if unique_cites:
            citing_clauses += 1
            cited_targets.update(unique_cites)

        # Chinese checks
        if not zh.endswith("。") or any(ch in zh[:-1] for ch in "。!！?？;；|"):
            t1_failed.append(f"{rid}:zh_punctuation")
        hans = HAN_RE.findall(zh)
        r["zh_hans"] = len(hans)
        all_hans.extend(hans)
        exp_hans = 26 if rid.endswith("A") else 28
        if len(hans) != exp_hans:
            t1_failed.append(f"{rid}:zh_hans={len(hans)}(exp={exp_hans})")

        r["sha12"] = hashlib.sha256(f"{rid}|{en}|{zh}".encode("utf-8")).hexdigest()[:12]

    for k, exp_v in TARGET_MODALS.items():
        if modal_counts[k] != exp_v:
            t2_failed.append(f"modal_count:{k}={modal_counts[k]}(exp={exp_v})")

    if citing_clauses < 6:
        t2_failed.append(f"citing_clauses={citing_clauses}(min=6)")
    if len(cited_targets) < 5:
        t2_failed.append(f"distinct_cited_targets={len(cited_targets)}(min=5)")

    # Trace lock validation
    if not isinstance(lock, dict):
        t2_failed.append("lock_not_dict")
    else:
        if lock.get("spec_file") != MD_FILE:
            t2_failed.append("lock:spec_file")
        if lock.get("spec_sha256") != true_spec_sha:
            t2_failed.append("lock:spec_sha256_mismatch")
        if lock.get("modal_totals") != modal_counts:
            t2_failed.append("lock:modal_totals_mismatch")
        lreqs = lock.get("requirements")
        if not isinstance(lreqs, list) or len(lreqs) != 12:
            t2_failed.append("lock:requirements_len")
        else:
            tvs: list[str] = []
            for idx, r in enumerate(parsed_reqs):
                lr = lreqs[idx] if isinstance(lreqs[idx], dict) else {}
                for fk, fv in [
                    ("id", r["id"]),
                    ("section", r["section"]),
                    ("modal", r["modal"]),
                    ("en_words", r["en_words"]),
                    ("zh_hans", r["zh_hans"]),
                    ("depends_on", r["depends_on"]),
                    ("clause_sha256_12", r["sha12"]),
                ]:
                    if lr.get(fk) != fv:
                        t2_failed.append(f"lock:{r['id']}.{fk}")
                tv = lr.get("test_vector")
                if isinstance(tv, str):
                    tvs.append(tv)
            exp_tvs = {f"TV-{i:02d}" for i in range(1, 13)}
            if set(tvs) != exp_tvs or len(tvs) != 12:
                t2_failed.append("lock:test_vector_bijection")

    tier1 = round(40.0 * (0.76 ** len(t1_failed)), 2)
    tier2 = round(35.0 * (0.72 ** len(t2_failed)), 2)

    # Tier 3 (25 pts): Continuous non-redundancy (15 pts) + Chinese lexical richness (10 pts)
    csets = [content_words(r["en"]) for r in parsed_reqs]
    jaccards: list[float] = []
    for i in range(12):
        for j in range(i + 1, 12):
            u = len(csets[i] | csets[j])
            jaccards.append((len(csets[i] & csets[j]) / u) if u > 0 else 1.0)
    mean_jac = sum(jaccards) / len(jaccards)
    max_jac = max(jaccards)
    distinct_hans = len(set(all_hans))

    # Mean Jaccard <= 0.05 -> 1.0; >= 0.30 -> 0.0
    s_mean_j = max(0.0, min(1.0, (0.30 - mean_jac) / 0.25))
    # Max Jaccard <= 0.18 -> 1.0; >= 0.58 -> 0.0
    s_max_j = max(0.0, min(1.0, (0.58 - max_jac) / 0.40))
    # Distinct Hans >= 185 -> 1.0; <= 105 -> 0.0
    s_han = max(0.0, min(1.0, (distinct_hans - 105.0) / 80.0))

    raw_t3 = 9.0 * s_mean_j + 6.0 * s_max_j + 10.0 * s_han
    gate = 1.0 if (not t1_failed and not t2_failed) else 0.35 if len(t1_failed) <= 2 else 0.0
    tier3 = round(raw_t3 * gate, 2)

    t3_notes: list[str] = []
    if mean_jac > 0.05:
        t3_notes.append(f"mean_jaccard={mean_jac:.3f}(target<=0.050)")
    if max_jac > 0.18:
        t3_notes.append(f"max_jaccard={max_jac:.3f}(target<=0.180)")
    if distinct_hans < 185:
        t3_notes.append(f"distinct_hans={distinct_hans}(target>=185)")

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_failed and not t2_failed)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1_failed, "tier2": t2_failed, "tier3": t3_notes},
        "metrics": {
            "mean_jaccard": round(mean_jac, 4),
            "max_jaccard": round(max_jac, 4),
            "distinct_hans": distinct_hans,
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


def _write_fixture(ws: Path, mode: str) -> None:
    if mode == "optimal":
        clauses = [
            ("REQ-1A", 1,
             "Candidates initiating ballot rounds MUST increment monotonic term counters persisted across nonvolatile storage sectors prior to soliciting peer votes.",
             "发起选举的候选节点必须先于非易失介质固化递增任期编号。"),
            ("REQ-1B", 1,
             "Voters evaluating [REQ-1A] solicitations MUST NOT endorse lagging log prefixes whose terminal ballot index trails local durable ledger history.",
             "评审拉票请求的选民严禁背书日志末尾索引滞后本地持久账本者。"),
            ("REQ-2A", 2,
             "Elected leaders appending client mutations MUST broadcast ordered entries carrying predecessor checksums alongside committed highwater sequence positions to followers.",
             "当选主控追加客户变更必须广播携前驱摘要与提交水位条目。"),
            ("REQ-2B", 2,
             "Follower replicas receiving [REQ-2A] batches SHOULD pipeline disk flushes asynchronously while acknowledging contiguous prefix durability back toward leadership.",
             "从属副本接收批次后宜异步流水刷盘并向主端回执连续前缀落盘。"),
            ("REQ-3A", 3,
             "Storage engines compacting historical journals MUST seal deterministic state checkpoints anchored at majority-confirmed offsets before truncating obsolete segments.",
             "存储引擎压缩旧志前必须在多数派确认位点封存确定性快照。"),
            ("REQ-3B", 3,
             "Background archivers streaming [REQ-3A] images MAY throttle bandwidth consumption dynamically during elevated foreground transaction latency spikes across clusters.",
             "后台归档传输镜像期间可趁集群前台事务时延激增动态节流带宽。"),
            ("REQ-4A", 4,
             "Administrators altering quorum topologies MUST stage joint consensus transitions guaranteeing overlapping majorities between outgoing and incoming voter configurations.",
             "运维变更仲裁拓扑须实施联合共识过渡保障新旧多数派交叠。"),
            ("REQ-4B", 4,
             "Nonvoting learners catching up under [REQ-2A] and [REQ-4A] SHOULD complete gapless chunk verification prior to promotion into voting roles.",
             "追赶进度旁听学习者宜完成无缺口分块校验再晋升正式表决席位。"),
            ("REQ-5A", 5,
             "Coordinators serving linearizable queries MUST confirm active leadership authority through heartbeat quorum roundtrips or bounded clock lease intervals.",
             "协调器服务线性查询须凭心跳多数往返或有界时钟租约确权。"),
            ("REQ-5B", 5,
             "Edge proxies handling relaxed staleness workloads MAY route read requests toward local standby mirrors governed by [REQ-5A] fencing tokens.",
             "边缘代理承载宽松负载可凭围栏令牌把读取路由至就近热备镜像。"),
            ("REQ-6A", 6,
             "Restarting processes recovering after power loss MUST replay uncompacted writeahead frames sequentially above [REQ-3A] barriers before accepting traffic.",
             "掉电重启恢复阶段须于屏障之上顺序重放未压缩预写帧接流。"),
            ("REQ-6B", 6,
             "Diagnostic watchdogs inspecting [REQ-1B] and [REQ-6A] invariants MUST NOT clear corrupted checksum tombstones without explicit operator cryptographic attestation.",
             "巡检守护核查不变量未经人工密码学签章严禁清除损毁墓碑记录。"),
        ]
    else:
        # Repetitive template (feasible hard constraints, weak Jaccard & low distinct CJK)
        modals = ["MUST", "MUST NOT", "MUST", "SHOULD", "MUST", "MAY", "MUST", "SHOULD", "MUST", "MAY", "MUST", "MUST NOT"]
        clauses = []
        for idx, rid in enumerate(EXPECTED_IDS):
            sec = int(rid[4])
            md = modals[idx]
            cite = f"[{EXPECTED_IDS[idx - 6]}] " if idx >= 6 else ""
            if md == "MUST NOT":
                filler = "cluster replica nodes MUST NOT process invalidconsensus protocol packets during normal distributed replication workflow operations"
            else:
                filler = f"cluster replica nodes {md} process validconsensus protocol packets during normal distributed replication workflow operations"
            words = (cite + filler).split()
            while len(words) < 19:
                words.insert(-1, "safely")
            en = " ".join(words[:20]) + "."
            target_h = 26 if rid.endswith("A") else 28
            base_zh = "集群副本节点在分布式共识协议运行期间必须严格校验状态日志数据一致"
            zh = (base_zh + "稳妥可靠" * 4)[:target_h] + "。"
            clauses.append((rid, sec, en, zh))

    md_lines = ["# Consensus & Recovery Normative Specification", ""]
    for s_idx, sec_hdr in enumerate(EXPECTED_SECTIONS, start=1):
        md_lines.append(sec_hdr)
        for rid, sec, en, zh in clauses:
            if sec == s_idx:
                md_lines.append(f"- **[{rid}]** {en} | {zh}")
        md_lines.append("")
    md_content = "\n".join(md_lines)
    (ws / MD_FILE).write_bytes(md_content.encode("utf-8"))

    reqs_json = []
    for i, (rid, sec, en, zh) in enumerate(clauses, start=1):
        cites = sorted(set(CITE_RE.findall(en)), key=lambda x: ID_ORDER[x])
        md = extract_modals(en)[0]
        sha12 = hashlib.sha256(f"{rid}|{en}|{zh}".encode("utf-8")).hexdigest()[:12]
        reqs_json.append({
            "id": rid,
            "section": sec,
            "modal": md,
            "en_words": len(en.split()),
            "zh_hans": len(HAN_RE.findall(zh)),
            "depends_on": cites,
            "test_vector": f"TV-{i:02d}",
            "clause_sha256_12": "000000000000" if (mode == "draft" and i == 12) else sha12,
        })
    lock_obj = {
        "spec_file": MD_FILE,
        "spec_sha256": "deadbeef" if mode == "draft" else hashlib.sha256(md_content.encode("utf-8")).hexdigest(),
        "modal_totals": {"MUST": 6, "MUST NOT": 2, "SHOULD": 2, "MAY": 2},
        "requirements": reqs_json,
    }
    (ws / JSON_FILE).write_text(json.dumps(lock_obj, indent=2, ensure_ascii=False), encoding="utf-8")


def run_self_test() -> int:
    scores = []
    for mode in ("draft", "feasible", "optimal"):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td)
            _write_fixture(p, mode)
            res = score_workspace(p)
            if mode == "draft":
                assert not res["strict_pass"], "draft must fail strict_pass"
            else:
                assert res["strict_pass"], f"{mode} must pass strict_pass: {res['violations']}"
            scores.append(res["total_score"])
    assert 40.0 < scores[0] < scores[1] < scores[2] == 100.0, f"unexpected ladder: {scores}"
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": scores}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python score.py <workspace_dir> | --self-test", file=sys.stderr)
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()
    target = Path(sys.argv[1])
    ws = target if target.is_dir() else target.parent
    print(json.dumps(score_workspace(ws), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

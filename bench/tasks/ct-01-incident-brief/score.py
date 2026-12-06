#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: ct-01-incident-brief
0 LLM tokens. Verifies all coupled structural, word-length, acrostic, letter-chain,
anchor-distribution, long-word uniqueness, and checksum constraints on `postmortem_brief.md`.
"""
from __future__ import annotations
from collections import Counter
import json
import re
import sys
from pathlib import Path
from typing import Any

TASK_ID = "ct-01-incident-brief"
DOMAIN = "constrained_text"
DELIVERABLE = "postmortem_brief.md"

EXPECTED_HEADINGS = ["## Impact", "## Root Cause", "## Remediation", "## Prevention"]
ACROSTIC = "QUORUMSAFETY"
ANCHORS = {"quorum", "failover", "backpressure", "idempotent", "canary", "telemetry", "ttl", "runbook"}
FORBIDDEN = {"very", "simply", "just", "obviously", "seamless", "robust", "utilize", "leverage", "synergy", "unfortunately"}
SECTION_NUMS = ["47", "13", "29", "89"]
DISALLOWED_PUNCT_RE = re.compile(r"[!?;:()\[\]`*_#-]")
WORD_RE = re.compile(r"[A-Za-z0-9]+")


def parse_sections(md_text: str) -> tuple[list[str], list[str], list[str]]:
    errors: list[str] = []
    lines = [ln.strip() for ln in md_text.strip().splitlines() if ln.strip()]
    headings: list[str] = []
    bodies: list[list[str]] = []
    cur_body: list[str] | None = None

    for ln in lines:
        if ln.startswith("#"):
            headings.append(ln)
            cur_body = []
            bodies.append(cur_body)
        else:
            if cur_body is None:
                errors.append("text_before_first_heading")
            else:
                cur_body.append(ln)

    joined_bodies = [" ".join(b).strip() for b in bodies]
    return headings, joined_bodies, errors


def split_sentences(body: str) -> tuple[list[str], list[str]]:
    errs: list[str] = []
    if DISALLOWED_PUNCT_RE.search(body):
        errs.append("disallowed_punctuation_or_markdown_in_body")
    if "'" in body or '"' in body:
        errs.append("quotes_or_apostrophes_in_body")
    stripped = body.strip()
    if not stripped.endswith("."):
        errs.append("section_missing_trailing_period")
    raw_parts = [p.strip() for p in stripped.split(".") if p.strip()]
    return raw_parts, errs


def score_markdown(md_text: str) -> dict[str, Any]:
    if not md_text.strip():
        return _fail("empty_document")

    headings, bodies, parse_errs = parse_sections(md_text)
    t1_v: list[str] = list(parse_errs)
    t2_v: list[str] = []
    t3_v: list[str] = []

    # Tier 1 (35 pts): 4 exact headings (10 pts) + 3 clean sentences per section (10 pts) + 12..16 words per sentence (15 pts)
    heading_pts = 10.0 if headings == EXPECTED_HEADINGS else 0.0
    if headings != EXPECTED_HEADINGS:
        t1_v.append(f"headings_mismatch:{headings}")

    all_sentences: list[str] = []
    section_sentences: list[list[str]] = []
    sent_count_hits = 0
    for idx, body in enumerate(bodies[:4]):
        sents, s_errs = split_sentences(body)
        for e in s_errs:
            t1_v.append(f"sec{idx+1}:{e}")
        if len(sents) == 3 and not s_errs:
            sent_count_hits += 1
        else:
            t1_v.append(f"sec{idx+1}_sentence_count={len(sents)}")
        section_sentences.append(sents)
        all_sentences.extend(sents)

    sent_struct_pts = 10.0 * (sent_count_hits / 4.0) if len(bodies) == 4 else 0.0

    word_lists = [WORD_RE.findall(s) for s in all_sentences]
    len_hits = 0
    for i, wl in enumerate(word_lists):
        if 12 <= len(wl) <= 16:
            len_hits += 1
        else:
            t1_v.append(f"s{i+1}_word_count={len(wl)}")
    len_pts = 15.0 * (len_hits / 12.0) if len(word_lists) == 12 else 15.0 * (len_hits / max(12, len(word_lists)))
    tier1 = round(heading_pts + sent_struct_pts + len_pts, 2)

    all_words_lower = [w.lower() for wl in word_lists for w in wl]
    counts = Counter(all_words_lower)

    # Tier 2 (40 pts):
    # - 11 cross-sentence letter-chain links (14 pts)
    # - 8 mandatory anchors exact-once + 2-per-section (12 pts)
    # - 0 forbidden words (4 pts)
    # - long-word (>=7 letters) global uniqueness (10 pts)
    chain_hits = 0
    for k in range(min(11, max(0, len(word_lists) - 1))):
        if word_lists[k] and word_lists[k + 1]:
            last_ch = word_lists[k][-1][0].lower()
            next_ch = word_lists[k + 1][0][0].lower()
            if last_ch == next_ch:
                chain_hits += 1
            else:
                t2_v.append(f"chain_s{k+1}_to_s{k+2}({word_lists[k][-1]}->{word_lists[k+1][0]})")
        else:
            t2_v.append(f"empty_sentence_at_{k+1}")
    if len(word_lists) != 12:
        t2_v.append(f"chain_incomplete_total_sentences={len(word_lists)}")
    chain_pts = 14.0 * (chain_hits / 11.0)

    anchor_hits = 0
    for a in sorted(ANCHORS):
        if counts[a] == 1:
            anchor_hits += 1
        else:
            t2_v.append(f"anchor_freq:{a}={counts[a]}")
    sec_anchor_hits = 0
    for idx, sents in enumerate(section_sentences[:4]):
        sec_words = [w.lower() for s in sents for w in WORD_RE.findall(s)]
        c = sum(1 for w in sec_words if w in ANCHORS)
        if c == 2:
            sec_anchor_hits += 1
        else:
            t2_v.append(f"sec{idx+1}_anchor_count={c}")
    anchor_pts = 8.0 * (anchor_hits / 8.0) + 4.0 * (sec_anchor_hits / 4.0)

    bad_used = [f for f in sorted(FORBIDDEN) if counts[f] > 0]
    for b in bad_used:
        t2_v.append(f"forbidden_word:{b}")
    forbid_pts = 4.0 if not bad_used else max(0.0, 4.0 - 2.0 * len(bad_used))

    long_dups = sorted([w for w, c in counts.items() if w.isalpha() and len(w) >= 7 and c > 1])
    for d in long_dups:
        t2_v.append(f"duplicate_long_word:{d}(x{counts[d]})")
    uniq_pts = round(10.0 * (0.65 ** len(long_dups)), 2) if all_words_lower else 0.0

    tier2 = round(chain_pts + anchor_pts + forbid_pts + uniq_pts, 2)

    # Tier 3 (25 pts): 12-sentence acrostic QUORUMSAFETY (15 pts) + exact 4-section checksum numerals (10 pts)
    acro_hits = 0
    if len(word_lists) == 12:
        for i, target_ch in enumerate(ACROSTIC):
            got_ch = word_lists[i][0][0].upper() if word_lists[i] else ""
            if got_ch == target_ch:
                acro_hits += 1
            else:
                t3_v.append(f"acrostic_s{i+1}(got={got_ch},exp={target_ch})")
    else:
        t3_v.append(f"acrostic_requires_12_sentences(got={len(word_lists)})")
        for i in range(min(12, len(word_lists))):
            if word_lists[i] and word_lists[i][0][0].upper() == ACROSTIC[i]:
                acro_hits += 1
    acro_pts = 15.0 * (acro_hits / 12.0)

    num_hits = 0
    for idx in range(4):
        sents = section_sentences[idx] if idx < len(section_sentences) else []
        sec_tokens = [w for s in sents for w in WORD_RE.findall(s)]
        digit_tokens = [t for t in sec_tokens if any(ch.isdigit() for ch in t)]
        if digit_tokens == [SECTION_NUMS[idx]]:
            num_hits += 1
        else:
            t3_v.append(f"sec{idx+1}_numerals(got={digit_tokens},exp=[{SECTION_NUMS[idx]}])")
    num_pts = 10.0 * (num_hits / 4.0)

    tier3 = round(acro_pts + num_pts, 2)
    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_v and not t2_v and not t3_v)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {"tier1": t1_v, "tier2": t2_v, "tier3": t3_v},
        "metrics": {
            "sentence_count": len(word_lists),
            "total_words": len(all_words_lower),
            "duplicate_long_words": len(long_dups),
        },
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


PERFECT_SAMPLE = """## Impact
Quorum loss delayed 47 regional writes across primary clusters during peak traffic under.
Users noticed elevated latency while edge proxies held incoming requests in memory over.
Operators triggered automatic failover within minutes so client sessions stayed safe in regions.

## Root Cause
Raft followers dropped heartbeats after 13 storage disks stalled behind saturated queues under.
Unbounded retry storms overwhelmed backpressure limits and starved election timers on leader mid.
Memory buffers hit ttl ceilings before alert monitors paged our duty crew swiftly.

## Remediation
Site engineers drained 29 stuck nodes and applied idempotent journal replay scripts again.
All replicas rejoined consensus once throttled ingestion calmed network bursts across racks fast.
Fresh canary checks confirmed zero packet drops before live streams shifted east.

## Prevention
Every cluster now feeds telemetry into admission caps so bursty loads stay bounded tightly.
Teams updated the runbook with 89 automated chaos drills covering disk stalls yearly.
Younger shards isolate noisy tenants early to keep global write paths steady.
"""


def run_self_test() -> int:
    # Archetype 0: Naive draft (breaks chain, repeats long words, misses acrostic & word bounds)
    naive = """## Impact
Quorum failed for 47 minutes and very many clusters saw failover issues today.
Clusters experienced high latency because primary clusters dropped packets across regional clusters.
Engineers worked fast to restore normal traffic for all affected users.

## Root Cause
Disk queues stalled on 13 hosts and triggered backpressure across the storage layer.
Retry loops bypassed ttl guards while telemetry pipelines lagged behind real events.
Simply put, leader elections timed out repeatedly under heavy load.

## Remediation
Operators ran idempotent recovery tools across 29 nodes and verified canary health.
Traffic returned to normal after replicas synced their commit logs.
All services resumed full operation without data loss.

## Prevention
Teams revised the runbook and added 89 automated regression checks.
Future releases will enforce stricter queue bounds.
Chaos testing now runs weekly.
"""
    # Archetype 1: Near-feasible draft (1 repeated >=7-letter word `clusters` and 1 broken chain link)
    near = PERFECT_SAMPLE.replace("across racks fast.", "across clusters now.")

    s0 = score_markdown(naive)
    s1 = score_markdown(near)
    s2 = score_markdown(PERFECT_SAMPLE)
    assert s2["strict_pass"], f"PERFECT_SAMPLE failed strict_pass: {s2['violations']}"
    assert not s0["strict_pass"] and not s1["strict_pass"]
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
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}"), indent=2))
        return 0
    text = file_path.read_text(encoding="utf-8")
    print(json.dumps(score_markdown(text), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

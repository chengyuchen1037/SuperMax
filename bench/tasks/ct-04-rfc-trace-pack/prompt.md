Author a synchronized two-file bilingual distributed consensus specification package consisting of `./consensus_rfc.md` and `./trace_lock.json` (leave no scratch files in the workspace).

### 1. Markdown Specification (`./consensus_rfc.md`, UTF-8 with LF `\n` line endings)
- Start with `# Consensus & Recovery Normative Specification` followed by **exactly 6 level-2 sections** in this exact order:
  1. `## 1. Quorum Election`
  2. `## 2. Log Replication`
  3. `## 3. Snapshot Compaction`
  4. `## 4. Membership Reconfiguration`
  5. `## 5. Read Linearizability`
  6. `## 6. Crash Recovery`
- Inside each section `k` (`1..6`), write **exactly 2 normative requirement bullet lines** with IDs `REQ-kA` and `REQ-kB` (`12` requirements total: `REQ-1A`, `REQ-1B`, ..., `REQ-6A`, `REQ-6B`), each on a single line formatted as:
  `- **[REQ-kX]** <EN_SPEC> | <ZH_SPEC>`
- **English normative clause (`<EN_SPEC>`)**:
  - Single sentence ending with `.` (no internal `.`, `?`, `!`, `;`, `|`, or newlines).
  - Exact whitespace-split token count (`str.split()`): **between 18 and 22 words inclusive** (`18 <= words <= 22`).
  - **RFC-2119 modal distribution**: Each `<EN_SPEC>` must contain **exactly one** uppercase modal phrase chosen from `MUST NOT`, `MUST`, `SHOULD`, `MAY` (matching `MUST NOT` as a single two-word modal phrase before checking `MUST`, and containing zero uppercase `SHALL`, `REQUIRED`, `OPTIONAL`, `RECOMMENDED`). Across all 12 requirements, the exact counts of modal phrases must be:
    - `MUST`: `6`
    - `MUST NOT`: `2`
    - `SHOULD`: `2`
    - `MAY`: `2`
  - **Backward dependency citations**: At least **6** of the 12 `<EN_SPEC>` clauses must cite one or more *strictly earlier* requirement IDs in bracketed form `[REQ-mY]` (where `(m, Y) < (k, X)` in document order; zero self-citations and zero forward citations). Across the 12 clauses, at least **5 distinct** earlier requirement IDs must be cited.
  - **Zero filler/hedge words** (case-insensitive whole word): `maybe`, `probably`, `simply`, `basically`, `etc`, `very`, `just`, `actually`, `obviously`.
- **Chinese normative clause (`<ZH_SPEC>`)**:
  - Single Chinese clause ending with `。` (no `!`, `！`, `?`, `？`, `;`, `；`, `|`, or newlines; `，` and `、` are permitted).
  - **Exact Han character count** (counting Unicode CJK Unified Ideographs `\u4e00-\u9fff` only):
    - Every `-A` requirement (`REQ-1A`..`REQ-6A`) must contain **exactly `26` Han characters**.
    - Every `-B` requirement (`REQ-1B`..`REQ-6B`) must contain **exactly `28` Han characters**.

### 2. Cryptographic Traceability Lockfile (`./trace_lock.json`)
Write valid UTF-8 JSON matching `./consensus_rfc.md` with zero discrepancy:
```json
{
  "spec_file": "consensus_rfc.md",
  "spec_sha256": "<64-char lowercase hex SHA-256 of exact LF-normalized consensus_rfc.md bytes>",
  "modal_totals": { "MUST": 6, "MUST NOT": 2, "SHOULD": 2, "MAY": 2 },
  "requirements": [
    {
      "id": "REQ-1A",
      "section": 1,
      "modal": "MUST",
      "en_words": 20,
      "zh_hans": 26,
      "depends_on": [],
      "test_vector": "TV-01",
      "clause_sha256_12": "<first 12 lowercase hex chars of SHA-256 over exact UTF-8 'REQ-1A|<EN_SPEC>|<ZH_SPEC>'>"
    }
  ]
}
```
- `requirements` must list all 12 items in exact order `REQ-1A`..`REQ-6B`.
- `depends_on` must list the exact unique cited `REQ-*` IDs appearing in `<EN_SPEC>`, sorted in document order.
- `test_vector` must form a bijection onto `TV-01`..`TV-12`.

### 3. Editorial & Lexical Quality Objective
Beyond satisfying every structural and cryptographic invariant above, maximize technical specificity and non-redundancy across all 12 requirements:
- **Minimize pairwise English content-word overlap**: Let `C(i)` be the set of lowercase alphanumeric words of length `>= 4` in `<EN_SPEC>_i` excluding `{must, should, with, from, that, this, when, into, only, each, upon, over, under, after, before}` and `req-*` tokens. Minimize both the mean pairwise Jaccard similarity `mean_{i<j} |C(i) ∩ C(j)| / |C(i) ∪ C(j)|` (target `<= 0.05`) and the maximum pairwise Jaccard similarity `max_{i<j}` (target `<= 0.18`).
- **Maximize Chinese lexical richness**: Across all `324` Han characters (`6*26 + 6*28`), maximize the number of distinct Han characters (target `>= 185` distinct Han characters).

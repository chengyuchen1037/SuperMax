Write an executive postmortem brief to `./postmortem_brief.md` describing a distributed consensus outage. Every structural, lexical, acrostic, word-chain, and numerical constraint below MUST hold simultaneously.

### Tokenization Definitions (used verbatim by the deterministic verifier)
- **Word**: Maximal contiguous token matching `[A-Za-z0-9]+` (do NOT use hyphens, apostrophes, or contractions in prose so word boundaries are unambiguous).
- **Sentence**: Text ending with a period `.` inside a section body. Do NOT use `!`, `?`, `;`, `:`, parentheses, or bullet lists anywhere in section bodies (commas `,` are allowed).

### Mandatory Constraints
1. **Exact Section Skeleton**:
   - The file must contain **only** 4 Markdown level-2 sections in this exact order:
     `## Impact`, `## Root Cause`, `## Remediation`, `## Prevention`
   - No title `#` heading, no extra headings, no code blocks, no tables.
2. **Sentence Count & Word-Count Bounds**:
   - Each of the 4 sections must contain **exactly 3 sentences** (`12` sentences total across the document, indexed `s_1` through `s_12`).
   - Every single sentence must contain **between `12` and `16` words inclusive**.
3. **12-Sentence Initial Acrostic (`QUORUMSAFETY`)**:
   - The first letters (case-insensitive) of sentences `s_1, s_2, ..., s_12` must spell **`Q U O R U M S A F E T Y`** in order (`s_1` starts with `Q`, `s_2` starts with `U`, ..., `s_12` starts with `Y`).
4. **Cross-Sentence Letter Chain (Terminal -> Next Initial)**:
   - For every `k` in `1..11`, the **last word** of sentence `s_k` must start with the **exact same letter** (case-insensitive) as the **first word** of sentence `s_{k+1}`! (Example: since `s_2` starts with `U`, the final word of `s_1` must start with `u`, such as `units` or `users`.)
5. **Mandatory Technical Anchors (Exact Frequency = 1, Balanced 2-per-Section)**:
   - Each of the following 8 words (exact case-insensitive match, no plural/suffix inflection) must appear **exactly once** in the entire document, with **exactly 2** of them placed in each of the 4 sections:
     `quorum`, `failover`, `backpressure`, `idempotent`, `canary`, `telemetry`, `ttl`, `runbook`
6. **Forbidden Filler Words**:
   - Zero occurrences (case-insensitive) of:
     `very`, `simply`, `just`, `obviously`, `seamless`, `robust`, `utilize`, `leverage`, `synergy`, `unfortunately`
7. **Long-Word Global Uniqueness (Anti-Repetition Coupling)**:
   - Across all 12 sentences combined, **no alphabetic word of length `>= 7` characters may appear more than once** (case-insensitive).
8. **Embedded Checksum Numerals**:
   - Include **exactly 4 integer tokens** across the entire document body—one per section:
     - `47` in `## Impact`
     - `13` in `## Root Cause`
     - `29` in `## Remediation`
     - `89` in `## Prevention` (`47 + 13 + 29 = 89`)
   - Zero other digits (`0-9`) may appear anywhere in the file.

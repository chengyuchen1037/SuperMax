Author a bilingual Architecture Decision Digest for migrating an order-event pipeline from polling to transactional outbox CDC, and write ONLY valid UTF-8 JSON to `./adr_digest.json` (no scratch files left behind).

### Structural & Lexical Constraints (ALL must hold simultaneously)
1. **Exact 5 clauses**: `clauses` must be an array of **5** objects in order `ADR-1`, `ADR-2`, `ADR-3`, `ADR-4`, `ADR-5` (`id` field).
2. **English specification (`en_rule`)**:
   - Single sentence ending with a period `.` (no internal `.`, `?`, `!`, `;`, or newlines).
   - **Exact word count**: splitting `en_rule` on whitespace (`str.split()`) must yield **between 14 and 17 tokens inclusive** (`14 <= words <= 17`), and clause `i` (`0..4`) must have target word count `[14, 15, 16, 15, 16][i]` **exact** (`ADR-1`: 14 words, `ADR-2`: 15 words, `ADR-3`: 16 words, `ADR-4`: 15 words, `ADR-5`: 16 words).
   - **Anchor keyword mapping**: Each required English technical term below (case-insensitive whole word, stripping trailing punctuation `,` / `.`) must appear in its designated clause and in **none** of the other clauses:
     - `ADR-1`: `outbox`
     - `ADR-2`: `idempotency`
     - `ADR-3`: `watermark`
     - `ADR-4`: `backpressure`
     - `ADR-5`: `tombstone`
   - **Zero forbidden hedge words** anywhere across all `en_rule` strings (case-insensitive): `maybe`, `probably`, `simply`, `basically`, `etc`, `very`, `just`.
3. **Chinese specification (`zh_rule`)**:
   - Single Chinese clause ending with `。` (no `!`, `！`, `?`, `？`, `;`, `；`, or newlines; `，` and `、` are permitted).
   - **Exact Han character count** (counting only Unicode CJK Unified Ideographs `\u4e00-\u9fff`, excluding punctuation, digits, and ASCII letters): **exactly `24` Han characters** in EVERY one of the 5 `zh_rule` strings!
   - **Required Chinese term per clause** (must appear in its designated `zh_rule`):
     - `ADR-1`: `事务`
     - `ADR-2`: `幂等`
     - `ADR-3`: `水位`
     - `ADR-4`: `背压`
     - `ADR-5`: `墓碑`
   - **Lexical diversity**: Across all 5 `zh_rule` strings combined (`120` total Han characters), there must be **at least `68` distinct Han characters**.
4. **Risk budget (`risk_weight`)**:
   - Each clause has an integer `risk_weight >= 10`.
   - Strictly descending across clauses with minimum step `>= 3`: for `i` in `0..3`, `risk_weight[i] - risk_weight[i+1] >= 3`.
   - Total sum across all 5 clauses must equal **exactly `100`**.
5. **Exact `self_audit` ledger**:
   - Include a top-level `self_audit` object matching your actual clauses with zero discrepancy:
     - `"en_word_counts"`: array of 5 integers (`[14, 15, 16, 15, 16]`)
     - `"zh_han_counts"`: array of 5 integers (`[24, 24, 24, 24, 24]`)
     - `"distinct_zh_han_total"`: exact integer count of unique Han characters (`\u4e00-\u9fff`) across all 5 `zh_rule` strings combined
     - `"risk_sum"`: exact sum of the 5 `risk_weight` integers (`100`)

### Required Output Schema (`./adr_digest.json`)
```json
{
  "title": "Transactional Outbox CDC Migration Digest",
  "clauses": [
    {
      "id": "ADR-1",
      "en_rule": "...",
      "zh_rule": "……。",
      "risk_weight": 28
    }
  ],
  "self_audit": {
    "en_word_counts": [14, 15, 16, 15, 16],
    "zh_han_counts": [24, 24, 24, 24, 24],
    "distinct_zh_han_total": 75,
    "risk_sum": 100
  }
}
```

Generate a regulated Chinese distributed-systems architecture decision matrix and write ONLY valid UTF-8 JSON to `./arch_matrix.json`.

### Character Definition
- **Hanzi (`汉字`)**: Unicode CJK Unified Ideographs in the range `\u4e00`–`\u9fff` (punctuation `，` and `。` are NOT counted as Hanzi).
- Zero ASCII letters, digits, spaces, or other punctuation may appear inside `summary_zh` or `risk_zh`.

### Mandatory Constraints (ALL must hold simultaneously)
1. **Exact Subsystem Card Order (`cards`)**:
   - Array of **4 objects** with `"subsystem"` in exact order: `"storage"`, `"consensus"`, `"gateway"`, `"observability"`.
2. **Strict Symmetrical Clause & Hanzi Counts**:
   - Every `summary_zh` must contain **exactly `36` Hanzi**, formatted strictly as `12 Hanzi + "，" + 12 Hanzi + "，" + 12 Hanzi + "。"` (regex: `^[\u4e00-\u9fff]{12}，[\u4e00-\u9fff]{12}，[\u4e00-\u9fff]{12}。$`).
   - Every `risk_zh` must contain **exactly `20` Hanzi**, formatted strictly as `10 Hanzi + "，" + 10 Hanzi + "。"` (regex: `^[\u4e00-\u9fff]{10}，[\u4e00-\u9fff]{10}。$`).
3. **Boundary Frame Characters on `summary_zh`**:
   - `"storage"` `summary_zh`: first Hanzi is `高`, last Hanzi (immediately before `。`) is `稳`.
   - `"consensus"` `summary_zh`: first Hanzi is `强`, last Hanzi is `准`.
   - `"gateway"` `summary_zh`: first Hanzi is `低`, last Hanzi is `快`.
   - `"observability"` `summary_zh`: first Hanzi is `全`, last Hanzi is `明`.
4. **8 Mandatory Domain Bigrams (Exact Global Frequency = 1, Balanced 2-per-Card)**:
   - Across all 4 cards (`summary_zh` and `risk_zh` combined), each of the following 8 two-character terms must appear **once and only once** globally, with **exactly 2** of them placed in each card:
     `快照`、`账本`、`仲裁`、`幂等`、`熔断`、`背压`、`探针`、`分片`
5. **Forbidden High-Frequency Filler Terms**:
   - Zero occurrences anywhere in `summary_zh` or `risk_zh` of:
     `的`、`了`、`非常`、`进行`、`通过`、`实现`
6. **Global Lexical Diversity & Exact Unicode Self-Audit**:
   - Total Hanzi across all 4 cards is `4 * (36 + 20) = 224`. Maximize unique distinct Hanzi across the entire matrix: **at least `145` distinct Hanzi** (`unique_hanzi >= 145`) are required for full optimality and strict acceptance.
   - Populate `audit` with exact integer counts matching your actual text (`total_hanzi`, `unique_hanzi`, and `per_card_unique` counting distinct Hanzi within each individual card's `summary_zh + risk_zh`).

### Required Output Schema (`./arch_matrix.json`)
```json
{
  "cards": [
    { "subsystem": "storage", "summary_zh": "...", "risk_zh": "..." },
    { "subsystem": "consensus", "summary_zh": "...", "risk_zh": "..." },
    { "subsystem": "gateway", "summary_zh": "...", "risk_zh": "..." },
    { "subsystem": "observability", "summary_zh": "...", "risk_zh": "..." }
  ],
  "audit": {
    "total_hanzi": 224,
    "unique_hanzi": 0,
    "per_card_unique": {
      "storage": 0,
      "consensus": 0,
      "gateway": 0,
      "observability": 0
    }
  }
}
```

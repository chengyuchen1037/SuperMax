Write a 4-stage SRE incident triage card as valid UTF-8 JSON to `./runbook_card.json` (leave no scratch files).

### Hard Constraints
1. `stages` must be an array of **4** objects with exact `stage_id` order `["S1-DETECT", "S2-ISOLATE", "S3-DRAIN", "S4-VERIFY"]`.
2. Each `en_action` must be a single English sentence ending with `.` (no internal `.?!;\n`), with **exact whitespace-split word counts `[12, 13, 14, 15]`** respectively, starting with the exact imperative verb `["Capture", "Fence", "Shift", "Confirm"]` (case-sensitive first token of each stage), and containing **zero** banned words (`maybe`, `probably`, `simply`, `just`, `etc`, `very`).
3. Each `zh_summary` must end with `。` (no internal `。!！?？;；\n`) and contain **exactly `20` Han characters** (`\u4e00-\u9fff`), including its stage anchor `["告警", "隔离", "引流", "核验"]` respectively, with at least `54` distinct Han characters across all 4 stages combined.
4. Each `sla_minutes` must be a positive integer `>= 3`, strictly increasing across the 4 stages (`sla[i+1] - sla[i] >= 3`), summing to **exactly `60`**.
5. Include `audit`: `{ "en_words": [12, 13, 14, 15], "zh_hans": [20, 20, 20, 20], "distinct_hans": <int>, "sla_total": 60 }` matching the actual content with zero discrepancy.

### Output Schema (`./runbook_card.json`)
```json
{
  "stages": [
    { "stage_id": "S1-DETECT", "en_action": "Capture ...", "zh_summary": "……。", "sla_minutes": 9 }
  ],
  "audit": {
    "en_words": [12, 13, 14, 15],
    "zh_hans": [20, 20, 20, 20],
    "distinct_hans": 62,
    "sla_total": 60
  }
}
```

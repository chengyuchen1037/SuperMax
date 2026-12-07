Route all 8 LLM inference queues into 3 GPU cluster pools (`0`, `1`, `2`) and write ONLY valid JSON to `./batch_route.json` (leave no scratch files).

### Queues (`id`, `vram_gb`, `tflops`, `tier_weight`, `allowed_pools`, `pool_queue_ms`)
- `realtime-chat`:   vram=18, tflops=24, weight=9, allowed=`[0, 1]`,    ms=`[12, 16, 28]`
- `code-assist`:     vram=22, tflops=28, weight=8, allowed=`[0, 1, 2]`, ms=`[14, 15, 22]`
- `voice-stream`:    vram=14, tflops=18, weight=9, allowed=`[0, 2]`,    ms=`[13, 25, 17]`
- `doc-rag`:         vram=20, tflops=20, weight=6, allowed=`[0, 1, 2]`, ms=`[18, 13, 16]`
- `vision-ocr`:      vram=16, tflops=22, weight=6, allowed=`[1, 2]`,    ms=`[24, 14, 15]`
- `embed-bulk`:      vram=12, tflops=16, weight=3, allowed=`[1, 2]`,    ms=`[20, 17, 11]`
- `eval-judge`:      vram=18, tflops=20, weight=5, allowed=`[0, 1, 2]`, ms=`[17, 15, 13]`
- `batch-summarize`: vram=16, tflops=14, weight=2, allowed=`[0, 1, 2]`, ms=`[19, 16, 10]`

### Hard Constraints (ALL must hold)
1. **Pool eligibility**: Every queue `q` must be placed in its `allowed_pools`.
2. **Per-pool capacity** (for every pool `p` in `0, 1, 2`):
   - Queue count in `[2, 3]`
   - Total `vram_gb <= 54`
   - Total `tflops <= 64`
3. **Isolation & contention rules**:
   - `("realtime-chat", "code-assist")` MUST NOT share a pool.
   - `("code-assist", "vision-ocr")` MUST NOT share a pool.
   - `("realtime-chat", "embed-bulk")` MUST NOT share a pool.
   - Any pool hosting `"voice-stream"` MUST have total `tflops <= 56` (jitter headroom).

### Objective (MINIMIZE `J` globally)
Compute `J` as the exact sum of:
1. **Weighted queue delay**: `sum_q (tier_weight(q) * pool_queue_ms(q)[p(q)])`
2. **VRAM spread penalty**: `2 * (max_p VRAM(p) - min_p VRAM(p))`
3. **Affinity bonus/penalty**: `+12` if `"doc-rag"` and `"embed-bulk"` are in DIFFERENT pools; `+9` if `"eval-judge"` shares a pool with `"realtime-chat"`.

### Required Output Schema (`./batch_route.json`)
```json
{
  "assignments": {
    "realtime-chat": 0,
    "code-assist": 1,
    "voice-stream": 0,
    "doc-rag": 2,
    "vision-ocr": 2,
    "embed-bulk": 2,
    "eval-judge": 1,
    "batch-summarize": 1
  },
  "reported_objective": 0,
  "pool_audit": [
    { "pool": 0, "count": 2, "vram_gb": 0, "tflops": 0 },
    { "pool": 1, "count": 3, "vram_gb": 0, "tflops": 0 },
    { "pool": 2, "count": 3, "vram_gb": 0, "tflops": 0 }
  ]
}
```

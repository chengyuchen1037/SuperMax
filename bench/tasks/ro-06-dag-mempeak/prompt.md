Schedule a **160-operator heterogeneous ML compute DAG (`O000`..`O159`)** onto **3 execution streams (`0`, `1`, `2`)** under a strict **1080 MB peak live HBM working-set budget**, and write ONLY valid JSON to `./dag_schedule.json` (write an initial valid baseline schedule to `./dag_schedule.json` promptly and overwrite it atomically whenever a strictly lower-objective feasible schedule is found; bound each individual solver script execution to `<= 15` seconds with zero detached background daemons or `sleep` loops, and place any temporary scripts in `$TMPDIR` so zero extra files remain in `./`).

### 1. Deterministic Compute Graph Specification (`O000`..`O159`)
For each integer `i` in `0..159` (operator ID `f"O{i:03d}"`), let `stage = i // 40` (`0..3`), `local = i % 40` (`0..39`), and `kind = (i * 5 + stage * 3 + (local // 3)) % 4`:
- **Output tensor size (`out_mb[i]`)**:
  `28 + ((i * 31 + 13) % 84) + (55 if local in (0, 1, 2, 20) else 0)`
- **Per-stream execution duration `durs[i]`, scratch workspace `ws[i]`, and compute cost `costs[i]`** (let `base_dur = 6 + ((i * 19 + 5) % 15)`):
  - If `kind in (0, 1)` (compute-heavy GEMM / Attention):
    - `durs = [base_dur, base_dur + 2 + (i % 3), base_dur * 2 + 5]`
    - `ws = [28 + (i % 20), 22 + (i % 16), 12 + (i % 10)]`
    - `costs = [14 + (i % 9), 11 + (i % 8), 22 + (i % 7)]`
  - Else (`kind in (2, 3)`, Norm / Activation / KV-Pack):
    - `durs = [base_dur + 4, base_dur + 3, max(3, base_dur - 2)]`
    - `ws = [18 + (i % 12), 16 + (i % 12), 10 + (i % 8)]`
    - `costs = [16 + (i % 7), 15 + (i % 6), 8 + (i % 5)]`
- **Cross-stream transfer latency (`xfer[i]`)**:
  `2 + (out_mb[i] // 28)`
- **Directed Precedence Edges `(u -> v)`** (deduplicated set of pairs `(u, v)` with `0 <= u < v < 160`, generated across all `i = 0..159`):
  - `local == 0`: if `stage > 0`, add `(i - 40 + 39, i)` and `(i - 40 + 19, i)`.
  - `local in (1, 2, 3, 4)`: add `(stage * 40, i)`; if `stage > 0 and local == 1`, also add `((stage - 1) * 40 + 20, i)`.
  - `5 <= local <= 18`: let `lane = (local - 5) % 4`, `prev = (i - 4) if local >= 9 else (stage * 40 + 1 + lane)`; add `(prev, i)`. If `local % 3 == 0`, let `other = (lane + 1) % 4`, `cand = stage * 40 + 1 + other + (((local - 5) // 4 - 1) * 4 if local >= 9 else 0)`; if `cand < i`, add `(cand, i)`. Additionally, if `stage >= 2 and local in (5, 13)`, add long-range skip edge `((stage - 2) * 40 + local, i)`.
  - `local in (19, 20)`: for `b in (15, 16, 17, 18)`, add `(stage * 40 + b, i)`; if `local == 20`, also add `(stage * 40, i)`.
  - `21 <= local <= 36`: let `lane = (local - 21) % 4`; if `local < 25`, add `(stage * 40 + (19 if lane < 2 else 20), i)`, else add `(i - 4, i)` and (if `local % 5 == 0 and (i - 3) > stage * 40 + 20`) add `(i - 3, i)`. Additionally, if `stage >= 1 and local == 25`, add cross-stage skip edge `((stage - 1) * 40 + 8, i)`.
  - `local in (37, 38)`: for `b in (33, 34, 35, 36)` with `(b % 2) == (local % 2)`, add `(stage * 40 + b, i)`, plus `(stage * 40 + 20, i)`.
  - `local == 39`: add `(stage * 40 + 37, i)`, `(stage * 40 + 38, i)`, and `(stage * 40 + 19, i)`.
  - *Reference check values*: Total unique directed edges = **`256`**;
    - `O000`: `kind=0`, `out_mb=96`, `durs=[11, 13, 27]`, `ws=[28, 22, 12]`, `costs=[14, 11, 22]`, `xfer=5`
    - `O020`: `kind=2`, `out_mb=128`, `durs=[20, 19, 14]`, `ws=[26, 24, 14]`, `costs=[22, 17, 8]`, `xfer=6`
    - `O159`: `kind=1`, `out_mb=98`, `durs=[17, 19, 39]`, `ws=[47, 37, 21]`, `costs=[20, 18, 27]`, `xfer=5`

### 2. Execution Semantics & Live HBM Working-Set Constraints
1. **Non-Preemptive Stream Serialization**:
   - Each operator `i` is assigned integer `stream in {0, 1, 2}`, `start >= 0`, and `end == start + durs[i][stream]`.
   - On each stream `s in {0, 1, 2}`, no two operators assigned to `s` may overlap in `[start, end)`.
2. **Precedence & Cross-Stream Synchronization**:
   - For every directed edge `(u -> v)`, `start[v] >= end[u]` if `stream[u] == stream[v]`, and **`start[v] >= end[u] + xfer[u]`** if `stream[u] != stream[v]`.
3. **Exact Live HBM Working-Set & Hard Cap (`<= 1080` MB)**:
   - Operator `u` allocates its output buffer `out_mb[u]` at cycle `start[u]` and holds it in HBM until **`free_time[u] = max([end[u]] + [end[v] for (u -> v)])`** (i.e. resident over `[start[u], free_time[u])`).
   - Operator `u` also holds its stream scratch workspace `ws[u][stream[u]]` during execution `[start[u], end[u])`.
   - At every integer cycle `t` in `[0, makespan)` (where `makespan = max_u end[u]`):
     `HBM(t) = sum_{u: start[u] <= t < free_time[u]} out_mb[u] + sum_{u: start[u] <= t < end[u]} ws[u][stream[u]]`
   - Peak HBM usage `peak_hbm_mb = max_{0 <= t < makespan} HBM(t)` MUST satisfy **`peak_hbm_mb <= 1080`**.

### 3. Optimization Objective (MINIMIZE `J`)
Minimize the exact integer objective:
`J = 18 * peak_hbm_mb + 10 * makespan + 22 * cross_stream_edges + total_op_cost`
where `cross_stream_edges` is the count of DAG edges `(u -> v)` with `stream[u] != stream[v]`, and `total_op_cost = sum_u costs[u][stream[u]]`.

### 4. Required Output Schema (`./dag_schedule.json`)
```json
{
  "schedule": [
    { "id": "O000", "stream": 0, "start": 0, "end": 11 }
  ],
  "summary": {
    "makespan": 0,
    "peak_hbm_mb": 0,
    "cross_stream_edges": 0,
    "total_op_cost": 0,
    "reported_objective": 0
  }
}
```
`schedule` must list all 160 operators (`O000`..`O159`), and every field in `summary` must match `schedule` with zero discrepancy.

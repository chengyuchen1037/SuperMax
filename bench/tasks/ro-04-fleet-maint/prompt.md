Schedule all 20 fleet maintenance jobs (`J01`..`J20`) onto 4 service bays (`0`, `1`, `2`, `3`) over integer hours `[0, 48]` and write ONLY valid JSON to `./maintenance_schedule.json` (leave no scratch files in the workspace).

### Service Bays & Calibration Blackout Windows
Each bay can run **at most one job at any hour**, jobs are **non-preemptive** (`end - start == duration`), and no job assigned to bay `b` may overlap bay `b`'s calibration blackout interval `[blackout_start, blackout_end)` (i.e., a job on bay `b` must satisfy `end <= blackout_start` OR `start >= blackout_end`):
- Bay `0`: blackout `[18, 21)` (hours 18, 19, 20 unavailable)
- Bay `1`: blackout `[22, 25)` (hours 22, 23, 24 unavailable)
- Bay `2`: blackout `[14, 17)` (hours 14, 15, 16 unavailable)
- Bay `3`: blackout `[26, 29)` (hours 26, 27, 28 unavailable)

Also each bay `b in {0, 1, 2, 3}` must host **between 4 and 6 jobs inclusive**.

### Tooling Family Setup Matrix (`setup_hours[prev_family][next_family]`)
Whenever two jobs `u` and `v` are assigned to the **same bay** with `u` executing before `v` (specifically for consecutive jobs on that bay), `start[v] >= end[u] + setup_hours[family[u]][family[v]]`:
- Same family (`f1 == f2`): `0` hours
- Different family:
  - `0 -> 1: 3`, `0 -> 2: 2`, `0 -> 3: 4`
  - `1 -> 0: 2`, `1 -> 2: 3`, `1 -> 3: 3`
  - `2 -> 0: 3`, `2 -> 1: 2`, `2 -> 3: 2`
  - `3 -> 0: 4`, `3 -> 1: 3`, `3 -> 2: 2`

*(Note: Total setup hours on a bay is the sum of `setup_hours[family[job_k]][family[job_{k+1}]]` over adjacent jobs in time order `k = 0..m-2` on that bay, regardless of idle gaps or blackouts between them.)*

### Jobs (`id`, `family`, `duration`, `power_kw`, `weight`, `release`, `deadline`, `allowed_bays`, `bay_cost`)
For every job `j`: `start` and `end` are integers, `start >= release`, `end == start + duration <= deadline <= 48`, and `bay in allowed_bays`:

| Job | Family | Dur | kW | Weight | Rel | Dead | Allowed Bays | Bay Cost `[B0, B1, B2, B3]` |
|---|---:|---:|---:|---:|---:|---:|---|---|
| `J01` | 0 | 4 | 8 | 5 | 0 | 16 | `[0, 1]` | `[18, 26, 99, 99]` |
| `J02` | 0 | 3 | 7 | 4 | 2 | 20 | `[0, 1, 2]` | `[16, 22, 25, 99]` |
| `J03` | 0 | 5 | 9 | 5 | 0 | 24 | `[0, 2]` | `[20, 99, 28, 99]` |
| `J04` | 0 | 3 | 6 | 3 | 6 | 30 | `[0, 1, 3]` | `[15, 19, 99, 24]` |
| `J05` | 0 | 4 | 7 | 3 | 12 | 38 | `[0, 2, 3]` | `[17, 99, 21, 26]` |
| `J06` | 1 | 4 | 9 | 5 | 0 | 18 | `[1, 2]` | `[99, 17, 25, 99]` |
| `J07` | 1 | 3 | 6 | 4 | 3 | 22 | `[0, 1, 3]` | `[24, 15, 99, 22]` |
| `J08` | 1 | 5 | 8 | 4 | 4 | 28 | `[1, 2, 3]` | `[99, 19, 24, 27]` |
| `J09` | 1 | 3 | 7 | 3 | 10 | 34 | `[0, 1, 2]` | `[23, 16, 20, 99]` |
| `J10` | 1 | 4 | 6 | 2 | 16 | 42 | `[1, 3]` | `[99, 18, 99, 21]` |
| `J11` | 2 | 3 | 8 | 5 | 0 | 14 | `[2, 3]` | `[99, 99, 15, 23]` |
| `J12` | 2 | 4 | 7 | 4 | 1 | 22 | `[0, 2, 3]` | `[25, 99, 17, 22]` |
| `J13` | 2 | 4 | 8 | 4 | 6 | 29 | `[1, 2]` | `[99, 23, 16, 99]` |
| `J14` | 2 | 5 | 6 | 3 | 12 | 36 | `[0, 2, 3]` | `[24, 99, 18, 21]` |
| `J15` | 2 | 3 | 5 | 2 | 18 | 44 | `[1, 2, 3]` | `[99, 22, 15, 19]` |
| `J16` | 3 | 4 | 9 | 5 | 0 | 17 | `[1, 3]` | `[99, 26, 99, 17]` |
| `J17` | 3 | 4 | 7 | 4 | 4 | 24 | `[2, 3]` | `[99, 99, 24, 16]` |
| `J18` | 3 | 3 | 8 | 4 | 8 | 28 | `[0, 1, 3]` | `[26, 23, 99, 15]` |
| `J19` | 3 | 5 | 7 | 3 | 14 | 39 | `[0, 3]` | `[25, 99, 99, 18]` |
| `J20` | 3 | 4 | 6 | 2 | 20 | 46 | `[1, 2, 3]` | `[99, 24, 22, 16]` |

### Precedence & Global Power Constraints
1. **Precedence handoffs** (for each directed edge `u -> v`, `start[v] >= end[u] + 1`):
   - `J01 -> J07`
   - `J06 -> J13`
   - `J11 -> J17`
   - `J16 -> J04`
   - `J02 -> J09`
   - `J12 -> J19`
   - `J08 -> J15`
   - `J18 -> J20`
2. **Facility hourly power cap**:
   - For every integer hour `t` in `0..47`, let `P(t)` be the sum of `power_kw` across all jobs with `start <= t < end`.
   - Every hour must satisfy **`P(t) <= 24`** kW.

### Optimization Objective (MINIMIZE `J`)
Minimize the exact integer objective:
`J = sum_j bay_cost[j][bay[j]] + sum_j weight[j] * (end[j] - release[j]) + 12 * makespan + 14 * total_setup_hours + 8 * peak_power_kw`
where:
- `makespan = max_j end[j]`
- `total_setup_hours` = sum across all 4 bays of `setup_hours` between consecutive jobs on each bay
- `peak_power_kw = max_{t in 0..47} P(t)`

### Required Output Schema (`./maintenance_schedule.json`)
```json
{
  "schedule": [
    { "id": "J01", "bay": 0, "start": 0, "end": 4 }
  ],
  "summary": {
    "makespan": 0,
    "total_bay_cost": 0,
    "weighted_flow_cost": 0,
    "total_setup_hours": 0,
    "peak_power_kw": 0,
    "reported_objective": 0
  }
}
```
`schedule` must list all 20 jobs (`J01`..`J20`), and every field in `summary` must match `schedule` with zero discrepancy.

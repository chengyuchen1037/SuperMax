Schedule all 10 microservices into 4 maintenance windows (`0`, `1`, `2`, `3`) and write ONLY valid JSON to `./release_plan.json`. Remove any temporary scratch files or keep `./release_plan.json` self-contained and exact.

### Services (`id`, `cpu`, `mem_gb`, `risk`, `deadline_window_inclusive`, `delay_weight`)
- `auth-core`:      cpu=4, mem=8,  risk=9, deadline=1, delay_weight=7
- `edge-gateway`:   cpu=3, mem=6,  risk=7, deadline=2, delay_weight=6
- `token-signer`:   cpu=2, mem=4,  risk=8, deadline=1, delay_weight=5
- `ledger-db`:      cpu=5, mem=12, risk=9, deadline=2, delay_weight=8
- `billing-worker`: cpu=4, mem=8,  risk=6, deadline=3, delay_weight=5
- `quota-engine`:   cpu=3, mem=6,  risk=5, deadline=2, delay_weight=4
- `audit-sink`:     cpu=2, mem=6,  risk=4, deadline=3, delay_weight=3
- `search-indexer`: cpu=4, mem=10, risk=5, deadline=3, delay_weight=4
- `notif-dispatch`: cpu=2, mem=4,  risk=3, deadline=3, delay_weight=2
- `metrics-agg`:    cpu=3, mem=6,  risk=4, deadline=3, delay_weight=3

### Hard Constraints (ALL must hold simultaneously)
1. **Deadline bounds**: For every service `i`, `0 <= w(i) <= deadline(i)`.
2. **Per-window capacity** (for every window `w` in `0, 1, 2, 3`):
   - Service count in `[2, 3]` (at least 2 and at most 3 services per window)
   - Total CPU `<= 11`
   - Total memory `<= 24`
3. **DAG rollout dependencies**:
   - `w(token-signer) >= w(auth-core)`
   - `w(edge-gateway) >= w(token-signer) + 1`
   - `w(billing-worker) >= w(ledger-db) + 1`
   - `w(quota-engine) >= w(auth-core) + 1`
   - `w(billing-worker) >= w(quota-engine)`
   - `w(audit-sink) >= w(ledger-db) + 1`
   - `w(notif-dispatch) >= w(edge-gateway) + 1`
4. **Mutual exclusion** (pairs that MUST NOT be placed in the same window):
   - `("auth-core", "ledger-db")`
   - `("edge-gateway", "ledger-db")`
   - `("billing-worker", "search-indexer")`
   - `("token-signer", "quota-engine")`
5. **Risk cap & consecutive-window cooldown**:
   - Every window `w` must have total risk `<= 19`.
   - For `w` in `0, 1, 2`: if window `w` has total risk `>= 17`, then window `w + 1` MUST have total risk `<= 14`.

### Optimization Objective (MINIMIZE `J` over all feasible schedules)
Compute `J` as the exact sum of four terms:
1. **Weighted rollout latency**: `sum_i (delay_weight(i) * w(i))`
2. **CPU imbalance penalty**: `2 * (max_w CPU(w) - min_w CPU(w))` across windows `0..3`
3. **Same-window handoff penalty**: `+4` for each non-strict DAG pair among `[("auth-core", "token-signer"), ("quota-engine", "billing-worker")]` scheduled in the exact same window
4. **Zero-slack deadline penalty**: `+3` for each service scheduled on its exact deadline (`w(i) == deadline(i)`)

### Required Output Schema (`./release_plan.json`)
```json
{
  "assignments": {
    "auth-core": 0,
    "edge-gateway": 2,
    "token-signer": 0,
    "ledger-db": 1,
    "billing-worker": 2,
    "quota-engine": 1,
    "audit-sink": 2,
    "search-indexer": 3,
    "notif-dispatch": 3,
    "metrics-agg": 3
  },
  "reported_objective": 0,
  "window_audit": [
    { "window": 0, "cpu": 0, "mem": 0, "risk": 0 },
    { "window": 1, "cpu": 0, "mem": 0, "risk": 0 },
    { "window": 2, "cpu": 0, "mem": 0, "risk": 0 },
    { "window": 3, "cpu": 0, "mem": 0, "risk": 0 }
  ]
}
```
Ensure `reported_objective` and every `window_audit` entry match your chosen `assignments` with zero arithmetic discrepancy, and minimize `J` globally.

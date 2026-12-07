Assign all 9 stateful traffic shards into 3 failover availability zones (`0`, `1`, `2`) and write ONLY valid JSON to `./failover_plan.json`. Remove any temporary scratch files so `./failover_plan.json` is clean and self-contained.

### Shards (`id`, `ingress_gbps`, `iops_k`, `blast_radius`, `allowed_zones`, `zone_latency_ms`)
- `auth-primary`:     ingress=4, iops=7,  blast=9, allowed=`[0, 1]`,    latency=`[8, 13, 24]`
- `auth-replica`:     ingress=3, iops=6,  blast=8, allowed=`[1, 2]`,    latency=`[19, 10, 14]`
- `checkout-primary`: ingress=5, iops=9,  blast=9, allowed=`[0, 1, 2]`, latency=`[9, 12, 18]`
- `checkout-replica`: ingress=4, iops=7,  blast=7, allowed=`[0, 1, 2]`, latency=`[16, 11, 13]`
- `inventory-core`:   ingress=4, iops=8,  blast=7, allowed=`[0, 2]`,    latency=`[11, 20, 12]`
- `payment-vault`:    ingress=3, iops=8,  blast=9, allowed=`[0, 1, 2]`, latency=`[14, 9, 15]`
- `stream-router`:    ingress=5, iops=5,  blast=5, allowed=`[0, 1, 2]`, latency=`[10, 13, 11]`
- `fraud-scorer`:     ingress=3, iops=6,  blast=6, allowed=`[1, 2]`,    latency=`[22, 12, 10]`
- `telemetry-bus`:    ingress=2, iops=4,  blast=3, allowed=`[0, 1, 2]`, latency=`[12, 11, 9]`

*(Note: `zone_latency_ms[z]` is the shard's base latency in zone `z` for `z` in `0, 1, 2`.)*

### Hard Constraints (ALL must hold simultaneously)
1. **Zone eligibility**: Every shard `s` must be placed in one of its `allowed_zones`.
2. **Balanced quorum & capacity** (for every zone `z` in `0, 1, 2`):
   - Exact shard count `== 3` (each zone hosts exactly 3 shards)
   - Total `ingress_gbps <= 12`
   - Total `iops_k <= 22`
   - Total `blast_radius <= 23`
3. **HA anti-affinity** (pairs that MUST NOT be placed in the same zone):
   - `("auth-primary", "auth-replica")`
   - `("checkout-primary", "checkout-replica")`
   - `("checkout-primary", "payment-vault")`
   - `("auth-primary", "payment-vault")`
4. **Coupled replication & blast-isolation rules**:
   - Let `dist(z1, z2) = abs(z1 - z2)`. Because `Zone 0` and `Zone 2` span a high-jitter trans-regional link (`dist == 2`), at most **ONE** of the two HA pairs `[("auth-primary", "auth-replica"), ("checkout-primary", "checkout-replica")]` may span `Zone 0 <-> Zone 2` (`abs(z(p) - z(r)) == 2`).
   - Any zone hosting `payment-vault` MUST have total `iops_k <= 20` (headroom reserve for HSM key rotation).

### Optimization Objective (MINIMIZE `J` over all feasible plans)
Compute `J` as the exact sum of four terms:
1. **Weighted latency cost**: `sum_s (ingress_gbps(s) * zone_latency_ms(s)[z(s)])`
2. **IOPS imbalance penalty**: `3 * (max_z IOPS(z) - min_z IOPS(z))` across zones `0..2`
3. **Cross-zone sync penalty**:
   - `6 * abs(z(auth-primary) - z(auth-replica))`
   - `+ 8 * abs(z(checkout-primary) - z(checkout-replica))`
   - `+ 5 * abs(z(checkout-primary) - z(inventory-core))`
4. **Co-location contention penalty**: `+7` if `"stream-router"` and `"checkout-primary"` share the same zone; `+5` if `"fraud-scorer"` and `"payment-vault"` share the same zone.

### Required Output Schema (`./failover_plan.json`)
```json
{
  "assignments": {
    "auth-primary": 0,
    "auth-replica": 1,
    "checkout-primary": 0,
    "checkout-replica": 1,
    "inventory-core": 2,
    "payment-vault": 2,
    "stream-router": 1,
    "fraud-scorer": 2,
    "telemetry-bus": 0
  },
  "reported_objective": 0,
  "zone_audit": [
    { "zone": 0, "count": 3, "ingress_gbps": 0, "iops_k": 0, "blast_radius": 0 },
    { "zone": 1, "count": 3, "ingress_gbps": 0, "iops_k": 0, "blast_radius": 0 },
    { "zone": 2, "count": 3, "ingress_gbps": 0, "iops_k": 0, "blast_radius": 0 }
  ]
}
```
Ensure `reported_objective` and all three `zone_audit` rows match `assignments` with zero discrepancy, and find the global minimum `J*`.

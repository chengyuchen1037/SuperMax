Compute the exact monthly cloud settlement ledger for all 8 enterprise tenants and write ONLY valid JSON to `./settlement.json`.

### Input Tenant Usage Table
| `id` | `org` | `region` | `compute_hrs` | `cud_hrs` | `storage_tb` | `egress_tb` | `uptime_bps` | `zero_retention` | `reverse_charge` |
|---|---|---|---:|---:|---:|---:|---:|---|---|
| `alpha-core` | `alpha` | `EU` | 217 | 180 | 12 | 4 | 9985 | `false` | `false` |
| `alpha-edge` | `alpha` | `EU` | 160 | 120 | 5 | 2 | 9995 | `true` | `true` |
| `alpha-ml` | `alpha` | `NA` | 220 | 260 | 18 | 6 | 9940 | `false` | `false` |
| `beta-lake` | `beta` | `APAC` | 410 | 300 | 30 | 3 | 9992 | `false` | `false` |
| `beta-pay` | `beta` | `EU` | 190 | 150 | 8 | 1 | 9970 | `true` | `false` |
| `beta-risk` | `beta` | `NA` | 95 | 100 | 4 | 5 | 9999 | `false` | `false` |
| `gamma-cdn` | `gamma` | `APAC` | 130 | 80 | 6 | 11 | 9945 | `false` | `false` |
| `gamma-gov` | `gamma` | `EU` | 280 | 280 | 20 | 2 | 9980 | `false` | `true` |

### Exact Contract Rules (apply Banker's rounding `ROUND_HALF_EVEN` to 2 decimals at every `round2(...)` step)
1. **Progressive Marginal Compute (`gross_compute`)**:
   - First `100` hours (`1..100`) at `$4.00/hr`; next `200` hours (`101..300`) at `$3.20/hr`; hours above `300` at `$2.50/hr`.
   - `gross_compute = round2(tier_sum)`.
2. **Committed-Use Discount & Unused Reservation (`net_compute`)**:
   - Let `covered = min(compute_hrs, cud_hrs)` and `unused = max(0, cud_hrs - compute_hrs)`.
   - `covered` hours receive a `30%` discount off that tenant's effective average rate (`gross_compute / compute_hrs`), while `unused` committed hours incur a `$1.20/hr` reservation fee:
     `net_compute = round2(gross_compute * (1 - 0.30 * covered / compute_hrs) + 1.20 * unused)`.
3. **Storage & Egress Fees**:
   - `storage_fee = round2(storage_tb * 22.00)`
   - First `1` TB of egress per tenant is free: `egress_fee = round2(max(0, egress_tb - 1) * 85.00)`.
4. **EU Sovereign Surcharge (`sovereign_surcharge`)**:
   - If `region == "EU"`: `round2(0.05 * (net_compute + storage_fee))` when `zero_retention == true`, otherwise `round2(0.12 * (net_compute + storage_fee))`.
   - If `region != "EU"`: `0.00`.
5. **SLA Service Credit (`sla_credit`)**:
   - Let `pre_credit_base = round2(net_compute + storage_fee + sovereign_surcharge)` (excludes `egress_fee`).
   - Raw credit rate: `0%` if `uptime_bps >= 9990`; `10%` if `9950 <= uptime_bps < 9990`; `25%` if `uptime_bps < 9950`.
   - Credit is capped at `40%` of `net_compute`: `sla_credit = min(round2(pre_credit_base * rate), round2(0.40 * net_compute))`.
   - `pre_voucher_subtotal = round2(pre_credit_base - sla_credit + egress_fee)`.
6. **Org Shared Voucher Cascade (`voucher_applied`, `net_pre_tax`)**:
   - Org voucher pools: `alpha = 600.00`, `beta = 450.00`, `gamma = 0.00`.
   - Within each `org`, allocate remaining pool strictly in **ascending ASCII order of `id`** (`alpha-core` -> `alpha-edge` -> `alpha-ml`, etc.):
     `voucher_applied = min(remaining_org_pool, pre_voucher_subtotal)`, then subtract `voucher_applied` from `remaining_org_pool`.
   - `net_pre_tax = round2(pre_voucher_subtotal - voucher_applied)`.
7. **Jurisdiction Tax (`tax`, `post_tax_total`)**:
   - `EU`: `0.00` if `reverse_charge == true`, else `round2(0.20 * net_pre_tax)`.
   - `APAC`: `round2(0.09 * net_pre_tax)`.
   - `NA`: `8.25%` sales tax applies **only to non-egress charges**, and vouchers offset non-egress charges (`pre_credit_base - sla_credit`) first before touching egress:
     `taxable_na = max(0.00, round2((pre_credit_base - sla_credit) - voucher_applied))`, `tax = round2(0.0825 * taxable_na)`.
   - `post_tax_total = round2(net_pre_tax + tax)`.

### Counterfactual CUD Optimization (`alpha_cud_optimization`)
Suppose `org == "alpha"` may transfer an integer `delta` in `[-50, 50]` committed hours from `alpha-ml` (`cud_hrs = 260 - delta`) to `alpha-core` (`cud_hrs = 180 + delta`), keeping `alpha-edge` and all rules (including the `$600.00` lexicographical voucher cascade and regional taxes) unchanged. Find the integer `delta` that minimizes the sum of `post_tax_total` across the 3 `alpha` tenants (break ties toward smaller `|delta|`).

### Required Output Schema (`./settlement.json`)
```json
{
  "tenants": [
    {
      "id": "alpha-core",
      "gross_compute": 0.0,
      "net_compute": 0.0,
      "storage_fee": 0.0,
      "egress_fee": 0.0,
      "sovereign_surcharge": 0.0,
      "sla_credit": 0.0,
      "voucher_applied": 0.0,
      "net_pre_tax": 0.0,
      "tax": 0.0,
      "post_tax_total": 0.0
    }
  ],
  "org_totals": {
    "alpha": { "net_pre_tax": 0.0, "tax": 0.0, "post_tax_total": 0.0 },
    "beta":  { "net_pre_tax": 0.0, "tax": 0.0, "post_tax_total": 0.0 },
    "gamma": { "net_pre_tax": 0.0, "tax": 0.0, "post_tax_total": 0.0 }
  },
  "grand_totals": {
    "net_pre_tax": 0.0,
    "tax": 0.0,
    "post_tax_total": 0.0
  },
  "alpha_cud_optimization": {
    "best_delta_hours": 0,
    "baseline_alpha_post_tax": 0.0,
    "optimized_alpha_post_tax": 0.0,
    "net_savings": 0.0
  }
}
```

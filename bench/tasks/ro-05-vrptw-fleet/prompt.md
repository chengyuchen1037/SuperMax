Plan and optimize routes for an electric delivery fleet serving **120 customers (`C001`..`C120`)** from central depot `D0` with **6 fast-charging stations (`S1`..`S6`)** over operational horizon `[0, 1440]` minutes, and write ONLY valid JSON to `./fleet_routes.json` (write an initial valid baseline to `./fleet_routes.json` promptly and overwrite it atomically whenever a strictly lower-cost feasible plan is found; bound each individual solver script execution to `<= 15` seconds with zero detached background daemons or `sleep` loops, and place any temporary scripts in `$TMPDIR` so zero extra files remain in `./`).

### 1. Deterministic Instance Specification
All coordinates are integer `(x, y)` points on `[0, 1000] × [0, 1000]`:
- **Depot `D0`**: `(500, 500)`
- **Fast-Charging Stations**:
  `S1:(250, 250)`, `S2:(750, 250)`, `S3:(850, 500)`, `S4:(750, 750)`, `S5:(250, 750)`, `S6:(150, 500)`
- **Distance & Travel Time** between any two nodes `u, v`:
  - `dist(u, v) = ceil(hypot(x_u - x_v, y_u - y_v))` (exact integer ceiling of Euclidean distance; `0` if `u == v`)
  - `travel_min(u, v) = ceil(dist(u, v) / 12)` (exact integer minutes)
- **Customers `C001`..`C120`** (for integer `i` in `1..120`, ID formatted `f"C{i:03d}"`):
  - Regional hubs `HUBS = [(200, 220), (800, 200), (860, 540), (760, 800), (220, 780), (160, 480)]`, `h = (i * 7 + 3) % 6`
  - Coordinates:
    - If `i % 5 == 0`: `x = (i * 173 + 91) % 920 + 40`, `y = (i * 251 + 137) % 920 + 40`
    - Else: `x = HUBS[h][0] + ((i * 61 + 17) % 161) - 80`, `y = HUBS[h][1] + ((i * 97 + 29) % 161) - 80`
  - Cargo & service:
    - `demand_kg = 12 + ((i * 37 + 11) % 34)`
    - `volume_dm3 = 18 + ((i * 53 + 7) % 48)`
    - `service_min = 8 + (i % 7) * 2`
  - Time window `[earliest, latest]` (let `d0 = travel_min(D0, C_i)`, `center_t = 110 + ((i * 109 + h * 190) % 1020)`, `half_w = 60 + ((i * 29) % 80)`):
    - `earliest = max(d0, center_t - half_w)`
    - `latest = min(1350 - service_min - d0, earliest + 2 * half_w)`
  - *Reference check values*:
    - `C001`: `(218, 826)`, `kg=26`, `vol=30`, `srv=10`, `window=[890, 1068]`
    - `C005`: `(76, 512)`, `kg=38`, `vol=50`, `srv=18`, `window=[910, 1160]`
    - `C120`: `(651, 857)`, `kg=43`, `vol=49`, `srv=10`, `window=[400, 600]`

### 2. Fleet, Capacity, Time-Window & EV Battery Rules
1. **Complete Customer Partition & Fleet Cap**:
   - Every customer `C001`..`C120` must appear **exactly once** across all routes.
   - Active vehicle count `num_vehicles = len(routes)` must satisfy **`1 <= num_vehicles <= 15`**.
2. **Route Structure & Chosen Departure Time**:
   - Each route `r` departs `D0` at a chosen integer minute `depart_min` (`0 <= depart_min <= 1440`) with full battery `1150`, visits a non-empty list `stops` of customer IDs (`C001`..`C120`, at least one customer per route) and optional charger IDs (`S1`..`S6`), and returns from its last stop to `D0` (`"D0"` must NOT appear inside `stops`).
3. **Dual Cargo Capacity**:
   - Total `demand_kg` of customers on a route must satisfy **`<= 320`**, and total `volume_dm3` must satisfy **`<= 460`**.
4. **Battery Dynamics & Fast-Charging**:
   - Driving leg `(u -> v)` consumes `dist(u, v)` battery units and `travel_min(u, v)` minutes. Upon arriving at every stop AND upon returning to `D0`, remaining battery `rem_batt` must satisfy **`rem_batt >= 0`**.
   - At a charger stop `S1`..`S6`: a route may include **at most 2 charger stops**, may **not** visit two chargers consecutively, recharges for `charge_min = ceil((1150 - rem_batt) / 25) + 6` integer minutes, and leaves with battery restored to `1150`.
5. **Customer Service Windows & Horizon**:
   - Arriving at customer `c` at `t_arr`: if `t_arr < earliest[c]`, the vehicle waits `wait = earliest[c] - t_arr` minutes and starts service at `t_start = earliest[c]`; otherwise `wait = 0` and `t_start = t_arr`.
   - Service start must satisfy **`t_start <= latest[c]`**, and the vehicle departs customer `c` at `t_start + service_min[c]`.
   - Final arrival back at `D0` (`return_min`) must satisfy **`return_min <= 1440`**.

### 3. Optimization Objective (MINIMIZE `J`)
Minimize the exact integer objective:
`J = 1200 * num_vehicles + total_distance + 4 * total_wait_min + 6 * total_charge_min + 2 * makespan_return_min`
where `total_distance`, `total_wait_min`, and `total_charge_min` are summed across all routes (including depot departure and return legs), and `makespan_return_min = max_r return_min[r]`.

### 4. Required Output Schema (`./fleet_routes.json`)
```json
{
  "routes": [
    {
      "vehicle_id": "V01",
      "depart_min": 185,
      "stops": ["C014", "C032", "S2", "C089"]
    }
  ],
  "summary": {
    "num_vehicles": 12,
    "total_distance": 0,
    "total_wait_min": 0,
    "total_charge_min": 0,
    "makespan_return_min": 0,
    "reported_objective": 0
  }
}
```
`vehicle_id` values must be unique non-empty strings, and every field in `summary` must match the exact simulated values of `routes` with zero discrepancy.

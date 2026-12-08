Build a self-contained, dual-viewport responsive FinOps & SLO observability dashboard in `./telemetry_dashboard.html` (single HTML5 file with inline CSS/SVG/JS only, zero external CDN/font/network requests; leave no scratch files in the workspace).

### 1. Deterministic 12-Service × 24-Hour Telemetry Dataset
Compute all displayed metrics and chart geometries from this exact integer dataset for services `S01`..`S12` (`i = 1..12`, ID `f"S{i:02d}"`) across hours `h = 0..23`:
- **Service metadata** (`i = 1..12`):
  - `NAMES = ["edge-proxy", "auth-token", "checkout-api", "pricing-calc", "stock-ledger", "pay-router", "fraud-engine", "raft-journal", "kv-storage", "cdc-streamer", "search-index", "notify-worker"]` (`name = NAMES[i - 1]`)
  - `REGIONS = ["us-east", "eu-west", "ap-south"]` (`region = REGIONS[(i - 1) % 3]`)
  - `SLO_MS = 25 + ((i * 7) % 5) * 10` (target P99 threshold in `ms`: `25, 35, 45, 55, or 65`)
- **Hourly series** (`i = 1..12`, `h = 0..23`):
  - Diurnal traffic wave `wave(h) = [42, 36, 33, 31, 34, 44, 58, 74, 88, 96, 102, 108, 105, 112, 118, 115, 109, 104, 98, 91, 82, 70, 56, 48][h]`
  - Hourly request rate (`rps[i][h]`): `int((220 + ((i * 97 + 31) % 480)) * wave(h) // 100)`
  - Hourly cloud spend in USD (`cost_usd[i][h]`): `int(rps[i][h] * (14 + (i % 5) * 3) // 100) + 8 + (i % 4) * 2`
  - Hourly P99 latency in `ms` (`p99_ms[i][h]`):
    `base_lat = 16 + ((i * 13 + 5) % 28)`
    `spike = 19 if (i in (3, 6, 8) and 13 <= h <= 16) else (11 if (i in (5, 10) and 9 <= h <= 11) else 0)`
    `p99_ms[i][h] = base_lat + int((wave(h) * (4 + (i % 4))) // 40) + spike`
- **Derived aggregates**:
  - Per-service (`i = 1..12`):
    - `svc_cost_24h[i] = sum_{h=0..23} cost_usd[i][h]`
    - `svc_peak_rps[i] = max_{h=0..23} rps[i][h]`
    - `svc_mean_p99[i] = round(sum_{h=0..23} p99_ms[i][h] / 24.0, 1)`
    - `svc_breach_hours[i] = count_{h=0..23}(p99_ms[i][h] > SLO_MS[i])`
    - `svc_status[i]`: `"CRITICAL"` if `svc_breach_hours[i] >= 4`, else `"WARNING"` if `svc_breach_hours[i] >= 1`, else `"HEALTHY"`
  - Hourly fleet totals (`h = 0..23`):
    - `hourly_cost[h] = sum_{i=1..12} cost_usd[i][h]`
    - `hourly_fleet_p99[h] = round(sum_{i=1..12} (p99_ms[i][h] * rps[i][h]) / sum_{i=1..12} rps[i][h], 1)` (RPS-weighted fleet P99)
  - Fleet 24h KPIs:
    - `TOTAL_SPEND_24H = sum_{h=0..23} hourly_cost[h]`
    - `PEAK_HOURLY_RPS = max_{h=0..23} sum_{i=1..12} rps[i][h]`
    - `FLEET_MEAN_P99 = round(sum_{h=0..23} hourly_fleet_p99[h] / 24.0, 1)`
    - `TOTAL_BREACH_SVC_HOURS = sum_{i=1..12} svc_breach_hours[i]`

### 2. Required Semantic DOM Panels & Data Attributes
1. **Header & 4 KPI Cards (`[data-panel="kpi-strip"]`)**:
   - Contains 4 cards (`data-kpi="total-spend"`, `data-kpi="fleet-p99"`, `data-kpi="peak-rps"`, `data-kpi="slo-breaches"`), each having a label and `<span data-kpi-value="...">` displaying the exact formatted KPI number (`TOTAL_SPEND_24H`, `FLEET_MEAN_P99`, `PEAK_HOURLY_RPS`, `TOTAL_BREACH_SVC_HOURS`).
2. **24-Hour Cost & Weighted P99 Combo SVG Chart (`[data-panel="timeseries-chart"]`)**:
   - Inline `<svg>` containing:
     - 24 vertical bar `<rect data-bar-hour="0">` .. `<rect data-bar-hour="23">` whose rendered pixel heights are proportional to `hourly_cost[h]` from a common baseline (`y + height` constant across all 24 bars, `height / max_height` within `±1.5%` of `hourly_cost[h] / max(hourly_cost)`);
     - A `<path data-series="p99">` or `<polyline data-series="p99">` (plus 24 vertex circles `<circle data-p99-hour="0..23">`) whose circle center `cy` values map linearly to `hourly_fleet_p99[h]` (`±1.5%` tolerance over the P99 axis range);
     - Readable X-axis hour labels, dual Y-axis scale ticks, and legend items.
3. **12-Service Ranked Spend Pareto SVG Chart (`[data-panel="pareto-chart"]`)**:
   - Inline `<svg>` sorting all 12 services in **descending order of `svc_cost_24h`** (`tie-break` by ascending ID), rendering 12 horizontal bars `<rect data-svc-bar="S01">` .. `<rect data-svc-bar="S12">` aligned to a common left origin `x`, with rendered bar widths proportional to `svc_cost_24h[i]` (`±1.5%`), non-overlapping service name labels on the left, and USD value labels on the right.
4. **12-Service Audit Table (`[data-panel="service-table"]`)**:
   - Semantic `<table>` with `<thead>` and 12 `<tr data-svc-row="S01..S12">`, displaying exact `ID`, `Name`, `Region`, `24h Spend`, `Peak RPS`, `Mean P99 / Target SLO`, `Breach Hours`, and `<span data-status-badge="S01..S12">` (`HEALTHY` / `WARNING` / `CRITICAL`).

### 3. Visual Layout, Multi-Device Responsiveness & Accessibility Quality
`./telemetry_dashboard.html` will be rendered in headless Chromium across widescreen desktop, tablet portrait, and mobile phone viewports:
- Ensure zero horizontal page overflow, zero clipped/truncated text, zero overlapping cards or panels, and zero colliding SVG chart labels/ticks/legends across screen sizes.
- Maintain WCAG 2.1 AA readable contrast (`>= 4.5:1`), semantic HTML/SVG accessibility landmarks and table headers, aligned tabular numeric typography, and balanced information density without excessive vertical scrolling on desktop.


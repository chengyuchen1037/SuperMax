Author a standalone, collision-free orthogonal distributed system topology diagram in `./topology_map.svg` (UTF-8 SVG 1.1, zero external fonts/images/scripts; leave no scratch files in the workspace).

### 1. Canvas & Required Semantic SVG Contract
- Root `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1360 880" width="1360" height="880">`.
- Include a full-canvas opaque background `<rect data-role="canvas-bg" x="0" y="0" width="1360" height="880" .../>` and a top header group `<g data-role="header">` containing the diagram title (`Distributed Consensus & Payment Mesh Topology`) and a protocol legend.
- **4 Security / Availability Zones** (`<g data-zone="<ZONE_ID>">`, each containing a zone frame `<rect data-zone-box="<ZONE_ID>" .../>` and a zone title `<text data-zone-title="<ZONE_ID>">` whose text includes both `<ZONE_ID>` and the zone name):
  1. `Z1-EDGE` — `Edge & Ingress Mesh` (4 services):
     - `edge-gw` (`网关入口 · P99 10ms`)
     - `waf-filter` (`流量清洗 · P99 6ms`)
     - `rate-guard` (`限流熔断 · P99 4ms`)
     - `auth-oidc` (`身份鉴权 · P99 15ms`)
  2. `Z2-CORE` — `Core Transaction Mesh` (6 services):
     - `order-api` (`订单编排 · P99 28ms`)
     - `cart-svc` (`购物车态 · P99 14ms`)
     - `pricing-eng` (`计价引擎 · P99 18ms`)
     - `inventory-lock` (`库存预占 · P99 22ms`)
     - `payment-orch` (`支付路由 · P99 35ms`)
     - `ledger-writer` (`清分记账 · P99 20ms`)
  3. `Z3-DATA` — `Consensus & State Store` (5 services):
     - `raft-coord` (`仲裁协调 · P99 8ms`)
     - `wal-replicator` (`日志复制 · P99 9ms`)
     - `mvcc-shard-a` (`分片存储A · P99 11ms`)
     - `mvcc-shard-b` (`分片存储B · P99 11ms`)
     - `cdc-outbox` (`变更捕获 · P99 16ms`)
  4. `Z4-OBS` — `Async Stream & Telemetry` (5 services):
     - `kafka-bus` (`事件总线 · P99 12ms`)
     - `fraud-scorer` (`风控评分 · P99 25ms`)
     - `audit-sink` (`审计归档 · P99 30ms`)
     - `metrics-agg` (`指标聚合 · P99 15ms`)
     - `alert-router` (`告警分发 · P99 10ms`)

### 2. Service Node Cards (`20` Cards Total)
- Each service `<SVC_ID>` must be rendered as `<g data-node="<SVC_ID>">` containing:
  - A card frame `<rect data-node-box="<SVC_ID>" .../>` (width `>= 136`, height `>= 48`);
  - At least two `<text>` elements (or `<tspan>` lines inside separate `<text>` elements) displaying the exact `<SVC_ID>` and its exact Chinese role + P99 string listed above.

### 3. Directed Orthogonal Connectors & Protocol Pills (`28` Edges Total)
Render all **28** directed dependencies below. For each edge `<SRC>-><DST>` with protocol tag `<PROTO>`, create `<g data-edge="<SRC>-><DST>">` containing:
1. `<path data-edge-path="<SRC>-><DST>" .../>` (or `<polyline data-edge-path="<SRC>-><DST>" .../>`) routed using **orthogonal** horizontal/vertical segments (optional rounded corner arcs `<= 8px`), starting within `<= 6px` of `SRC`'s card border, ending within `<= 8px` of `DST`'s card border, and terminating with a visible directional arrowhead (`marker-end` or explicit `<polygon>`/`<path>` tip).
2. `<g data-edge-label="<SRC>-><DST>">` containing a background pill `<rect .../>` and `<text>` showing exact `<PROTO>`, positioned along its own connector path (pill center within `<= 14px` of `data-edge-path`).

Required 28 edges (`SRC->DST : PROTO`):
- Ingress & Auth (`7`):
  `edge-gw->waf-filter:mTLS`, `waf-filter->rate-guard:gRPC`, `rate-guard->auth-oidc:gRPC`, `waf-filter->order-api:mTLS`, `waf-filter->cart-svc:mTLS`, `auth-oidc->order-api:JWT`, `auth-oidc->payment-orch:JWT`
- Core Transaction (`7`):
  `cart-svc->pricing-eng:gRPC`, `order-api->cart-svc:gRPC`, `order-api->pricing-eng:gRPC`, `order-api->inventory-lock:2PC`, `order-api->payment-orch:2PC`, `payment-orch->ledger-writer:2PC`, `payment-orch->fraud-scorer:gRPC`
- State & Consensus (`8`):
  `inventory-lock->raft-coord:Raft`, `inventory-lock->mvcc-shard-a:SQL`, `ledger-writer->raft-coord:Raft`, `ledger-writer->mvcc-shard-b:SQL`, `raft-coord->wal-replicator:Raft`, `wal-replicator->mvcc-shard-a:WAL`, `wal-replicator->mvcc-shard-b:WAL`, `mvcc-shard-b->cdc-outbox:CDC`
- Async & Telemetry (`6`):
  `cdc-outbox->kafka-bus:CDC`, `order-api->kafka-bus:Async`, `kafka-bus->fraud-scorer:Async`, `kafka-bus->audit-sink:Async`, `edge-gw->metrics-agg:OTLP`, `rate-guard->alert-router:OTLP`

### 4. Visual Geometry, Accessibility & Layout Quality
`./topology_map.svg` will be rendered in headless Chromium at `1360×880`:
- Keep all text elements and badges readable (`>= 4.5:1` WCAG 2.1 contrast) and strictly padded inside their enclosing cards, pills, and zone frames within the `1360×880` canvas.
- Route all orthogonal connectors cleanly without piercing unrelated service cards or colliding edge-label pills with nodes, zone headers, or other labels, while organizing node placements and routing channels for high topological clarity and visual balance.


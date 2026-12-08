#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: vl-01-topology-svg
0 LLM tokens. Renders `./topology_map.svg` in headless Chromium at 1360x880 via
`bench/lib/chromium-dom-probe.mjs` and evaluates live Blink text/card/zone containment,
WCAG 2.1 contrast, orthogonal connector routing, obstacle avoidance, pill collisions,
and continuous graph-drawing aesthetics (crossings, foreign pill piercings, bends,
wirelength, and canvas balance).

Usage:
  python score.py <workspace_dir_or_svg_file>
  python score.py --self-test
"""
from __future__ import annotations
import html
import json
import math
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

TASK_ID = "vl-01-topology-svg"
DOMAIN = "visual_layout"
DELIVERABLE = "topology_map.svg"

PROBE_SCRIPT = Path(__file__).resolve().parents[2] / "lib" / "chromium-dom-probe.mjs"

ZONES: dict[str, dict[str, Any]] = {
    "Z1-EDGE": {
        "title": "Edge & Ingress Mesh",
        "nodes": [
            ("edge-gw", "网关入口 · P99 10ms"),
            ("waf-filter", "流量清洗 · P99 6ms"),
            ("rate-guard", "限流熔断 · P99 4ms"),
            ("auth-oidc", "身份鉴权 · P99 15ms"),
        ],
    },
    "Z2-CORE": {
        "title": "Core Transaction Mesh",
        "nodes": [
            ("order-api", "订单编排 · P99 28ms"),
            ("cart-svc", "购物车态 · P99 14ms"),
            ("pricing-eng", "计价引擎 · P99 18ms"),
            ("inventory-lock", "库存预占 · P99 22ms"),
            ("payment-orch", "支付路由 · P99 35ms"),
            ("ledger-writer", "清分记账 · P99 20ms"),
        ],
    },
    "Z3-DATA": {
        "title": "Consensus & State Store",
        "nodes": [
            ("raft-coord", "仲裁协调 · P99 8ms"),
            ("wal-replicator", "日志复制 · P99 9ms"),
            ("mvcc-shard-a", "分片存储A · P99 11ms"),
            ("mvcc-shard-b", "分片存储B · P99 11ms"),
            ("cdc-outbox", "变更捕获 · P99 16ms"),
        ],
    },
    "Z4-OBS": {
        "title": "Async Stream & Telemetry",
        "nodes": [
            ("kafka-bus", "事件总线 · P99 12ms"),
            ("fraud-scorer", "风控评分 · P99 25ms"),
            ("audit-sink", "审计归档 · P99 30ms"),
            ("metrics-agg", "指标聚合 · P99 15ms"),
            ("alert-router", "告警分发 · P99 10ms"),
        ],
    },
}

NODE_TO_ZONE: dict[str, str] = {}
NODE_SUBTITLE: dict[str, str] = {}
for _zid, _zinfo in ZONES.items():
    for _nid, _sub in _zinfo["nodes"]:
        NODE_TO_ZONE[_nid] = _zid
        NODE_SUBTITLE[_nid] = _sub

EDGES: list[tuple[str, str, str]] = [
    ("edge-gw", "waf-filter", "mTLS"),
    ("waf-filter", "rate-guard", "gRPC"),
    ("rate-guard", "auth-oidc", "gRPC"),
    ("waf-filter", "order-api", "mTLS"),
    ("waf-filter", "cart-svc", "mTLS"),
    ("auth-oidc", "order-api", "JWT"),
    ("auth-oidc", "payment-orch", "JWT"),
    ("cart-svc", "pricing-eng", "gRPC"),
    ("order-api", "cart-svc", "gRPC"),
    ("order-api", "pricing-eng", "gRPC"),
    ("order-api", "inventory-lock", "2PC"),
    ("order-api", "payment-orch", "2PC"),
    ("payment-orch", "ledger-writer", "2PC"),
    ("payment-orch", "fraud-scorer", "gRPC"),
    ("inventory-lock", "raft-coord", "Raft"),
    ("inventory-lock", "mvcc-shard-a", "SQL"),
    ("ledger-writer", "raft-coord", "Raft"),
    ("ledger-writer", "mvcc-shard-b", "SQL"),
    ("raft-coord", "wal-replicator", "Raft"),
    ("wal-replicator", "mvcc-shard-a", "WAL"),
    ("wal-replicator", "mvcc-shard-b", "WAL"),
    ("mvcc-shard-b", "cdc-outbox", "CDC"),
    ("cdc-outbox", "kafka-bus", "CDC"),
    ("order-api", "kafka-bus", "Async"),
    ("kafka-bus", "fraud-scorer", "Async"),
    ("kafka-bus", "audit-sink", "Async"),
    ("edge-gw", "metrics-agg", "OTLP"),
    ("rate-guard", "alert-router", "OTLP"),
]

IN_PAGE_PROBE_JS = r"""
(vp) => {
  const svg = document.querySelector('svg');
  if (!svg) return { error: 'no_svg_root' };
  const svgRect = svg.getBoundingClientRect();
  const vb = svg.getAttribute('viewBox') || '';

  function boxOf(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: r.left - svgRect.left,
      y: r.top - svgRect.top,
      w: r.width,
      h: r.height,
      x2: r.right - svgRect.left,
      y2: r.bottom - svgRect.top,
    };
  }

  function parseColor(str) {
    if (!str || str === 'none' || str === 'transparent') return null;
    const m = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    const c = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillStyle = str;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  function relLum(rgb) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }

  function contrast(c1, c2) {
    if (!c1 || !c2) return 1.0;
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function fillOf(el) {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const raw = cs.fill && cs.fill !== 'none' ? cs.fill : el.getAttribute('fill');
    if (!raw || raw === 'none') return null;
    const op = parseFloat(cs.fillOpacity || '1') * parseFloat(cs.opacity || '1');
    if (op < 0.5) return null;
    if (raw.startsWith('url(')) {
      const gm = raw.match(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/i);
      const gradEl = gm ? document.getElementById(gm[1]) : null;
      if (!gradEl) return null;
      const stops = Array.from(gradEl.querySelectorAll('stop'));
      if (stops.length === 0) return null;
      let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
      for (const st of stops) {
        const scs = getComputedStyle(st);
        const c = parseColor(scs.stopColor || st.getAttribute('stop-color') || '#000000');
        if (!c) continue;
        const sOp = parseFloat(scs.stopOpacity || st.getAttribute('stop-opacity') || '1');
        const a = c[3] * (Number.isFinite(sOp) ? sOp : 1);
        sumR += c[0] * a;
        sumG += c[1] * a;
        sumB += c[2] * a;
        sumA += a;
      }
      if (sumA / stops.length < 0.5) return null;
      return [sumR / sumA, sumG / sumA, sumB / sumA, sumA / stops.length];
    }
    return parseColor(raw);
  }

  function effectiveSvgBg(el, fallback) {
    if (!el) return fallback;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const rects = Array.from(svg.querySelectorAll('rect'));
    for (let i = rects.length - 1; i >= 0; i--) {
      const re = rects[i];
      const rb = re.getBoundingClientRect();
      if (cx >= rb.left && cx <= rb.right && cy >= rb.top && cy <= rb.bottom) {
        const f = fillOf(re);
        if (f) return f;
      }
    }
    return fallback;
  }

  function minTextContrast(textEl, bgFallback) {
    if (!textEl) return 1.0;
    const bg = effectiveSvgBg(textEl, bgFallback);
    const tspans = Array.from(textEl.querySelectorAll('tspan')).filter((ts) => (ts.textContent || '').trim().length > 0);
    if (tspans.length > 0) {
      let minC = 99;
      for (const ts of tspans) {
        const tf = fillOf(ts) || fillOf(textEl) || parseColor(getComputedStyle(ts).color);
        minC = Math.min(minC, contrast(tf, bg));
      }
      return minC;
    }
    const tf = fillOf(textEl) || parseColor(getComputedStyle(textEl).color);
    return contrast(tf, bg);
  }

  const bgEl = svg.querySelector('[data-role="canvas-bg"]');
  const canvasFill = fillOf(bgEl) || [250, 249, 246, 1];
  const headerEl = svg.querySelector('[data-role="header"]');
  const headerBox = boxOf(headerEl);
  const headerText = headerEl ? (headerEl.textContent || '').replace(/\s+/g, ' ').trim() : '';

  const zones = {};
  for (const zEl of svg.querySelectorAll('[data-zone]')) {
    const zid = zEl.getAttribute('data-zone');
    const bEl = zEl.querySelector(`[data-zone-box="${zid}"]`) || zEl.querySelector('rect');
    const tEl = zEl.querySelector(`[data-zone-title="${zid}"]`);
    const zFill = fillOf(bEl) || canvasFill;
    zones[zid] = {
      box: boxOf(bEl),
      titleBox: boxOf(tEl),
      titleText: tEl ? (tEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
      titleContrast: minTextContrast(tEl, zFill),
      fill: zFill,
    };
  }

  const nodes = {};
  for (const nEl of svg.querySelectorAll('[data-node]')) {
    const nid = nEl.getAttribute('data-node');
    const bEl = nEl.querySelector(`[data-node-box="${nid}"]`) || nEl.querySelector('rect');
    const nFill = fillOf(bEl) || canvasFill;
    const textEls = Array.from(nEl.querySelectorAll('text'));
    const texts = textEls.map((te) => {
      const cs = getComputedStyle(te);
      return {
        text: (te.textContent || '').replace(/\s+/g, ' ').trim(),
        box: boxOf(te),
        fontSize: parseFloat(cs.fontSize || '12'),
        contrast: minTextContrast(te, nFill),
      };
    });
    nodes[nid] = {
      box: boxOf(bEl),
      combinedText: (nEl.textContent || '').replace(/\s+/g, ' ').trim(),
      texts,
    };
  }

  const edges = {};
  for (const eEl of svg.querySelectorAll('[data-edge]')) {
    const eid = eEl.getAttribute('data-edge');
    const pEl = eEl.querySelector(`[data-edge-path="${eid}"]`) || eEl.querySelector('path, polyline');
    const lEl = eEl.querySelector(`[data-edge-label="${eid}"]`);
    const pillRectEl = lEl ? lEl.querySelector('rect') : null;
    const pillTextEl = lEl ? lEl.querySelector('text') : null;
    const pillFill = fillOf(pillRectEl) || canvasFill;
    const pillTextFill = pillTextEl ? (fillOf(pillTextEl) || parseColor(getComputedStyle(pillTextEl).color)) : null;
    const pillFontSize = pillTextEl ? parseFloat(getComputedStyle(pillTextEl).fontSize || '10') : 0;

    let samples = [];
    let totalLen = 0;
    let hasArrow = false;
    if (pEl && typeof pEl.getTotalLength === 'function') {
      totalLen = pEl.getTotalLength();
      const ctm = pEl.getScreenCTM();
      const step = Math.max(2.5, Math.min(4.0, totalLen / 40));
      if (totalLen > 0 && ctm) {
        for (let s = 0; s <= totalLen; s += step) {
          const pt = pEl.getPointAtLength(s);
          const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e - svgRect.left;
          const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f - svgRect.top;
          samples.push([Math.round(sx * 100) / 100, Math.round(sy * 100) / 100]);
        }
        const ptEnd = pEl.getPointAtLength(totalLen);
        const ex = ptEnd.x * ctm.a + ptEnd.y * ctm.c + ctm.e - svgRect.left;
        const ey = ptEnd.x * ctm.b + ptEnd.y * ctm.d + ctm.f - svgRect.top;
        const last = samples[samples.length - 1];
        if (!last || Math.hypot(last[0] - ex, last[1] - ey) > 0.5) {
          samples.push([Math.round(ex * 100) / 100, Math.round(ey * 100) / 100]);
        }
      }
      const me = getComputedStyle(pEl).markerEnd || pEl.getAttribute('marker-end') || '';
      if (me && me !== 'none' && me.includes('url(')) {
        const mMatch = me.match(/#([^)"']+)/);
        if (!mMatch || svg.querySelector(`marker#${CSS.escape(mMatch[1])}`)) hasArrow = true;
      }
      if (!hasArrow) {
        const extraShapes = eEl.querySelectorAll('polygon, path');
        if (extraShapes.length >= 2 || eEl.querySelector('polygon')) hasArrow = true;
      }
    }

    edges[eid] = {
      totalLen,
      samples,
      hasArrow,
      dAttr: pEl ? (pEl.getAttribute('d') || pEl.getAttribute('points') || '') : '',
      pillBox: boxOf(pillRectEl),
      pillTextBox: boxOf(pillTextEl),
      pillText: pillTextEl ? (pillTextEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
      pillContrast: minTextContrast(pillTextEl, pillFill),
      pillFontSize,
    };
  }

  return {
    viewBox: vb,
    svgBox: { w: svgRect.width, h: svgRect.height },
    hasBg: Boolean(bgEl),
    headerBox,
    headerText,
    zones,
    nodes,
    edges,
  };
}
"""

# Champion energy anchor (calibrated on barycenter + channel-sorted layout)
E_CHAMP = 110.0
E_REF_WORST = 460.0


def rect_overlap_area(a: dict[str, float] | None, b: dict[str, float] | None, pad: float = 0.0) -> float:
    if not a or not b:
        return 0.0
    ix = min(a["x2"] + pad, b["x2"] + pad) - max(a["x"] - pad, b["x"] - pad)
    iy = min(a["y2"] + pad, b["y2"] + pad) - max(a["y"] - pad, b["y"] - pad)
    if ix <= 0.4 or iy <= 0.4:
        return 0.0
    return ix * iy


def rect_contains(outer: dict[str, float] | None, inner: dict[str, float] | None, pad: float = 0.0) -> bool:
    if not outer or not inner:
        return False
    return (
        inner["x"] >= outer["x"] + pad - 0.6
        and inner["y"] >= outer["y"] + pad - 0.6
        and inner["x2"] <= outer["x2"] - pad + 0.6
        and inner["y2"] <= outer["y2"] - pad + 0.6
    )


def dist_point_to_rect_border(px: float, py: float, r: dict[str, float]) -> float:
    # Distance to the perimeter of rectangle r (0 if on perimeter; positive inside or outside)
    inside = (r["x"] <= px <= r["x2"]) and (r["y"] <= py <= r["y2"])
    if inside:
        return min(px - r["x"], r["x2"] - px, py - r["y"], r["y2"] - py)
    dx = max(r["x"] - px, 0.0, px - r["x2"])
    dy = max(r["y"] - py, 0.0, py - r["y2"])
    return math.hypot(dx, dy)


def point_strictly_inside_rect(px: float, py: float, r: dict[str, float], margin: float = 2.0) -> bool:
    return (r["x"] + margin < px < r["x2"] - margin) and (r["y"] + margin < py < r["y2"] - margin)


def extract_orthogonal_segments(samples: list[list[float]]) -> tuple[list[tuple[float, float, float, float]], int, float]:
    """Simplify dense samples into axis-aligned/dominant segments, count bends and non-orthogonal length."""
    if len(samples) < 2:
        return [], 0, 999.0
    non_ortho_len = 0.0
    tot_len = 0.0
    dirs: list[str] = []
    segs: list[tuple[float, float, float, float]] = []

    # Compress collinear steps
    pts = [samples[0]]
    for p in samples[1:]:
        if math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) >= 1.0:
            pts.append(p)
    if len(pts) < 2:
        return [], 0, 999.0

    cur_start = pts[0]
    cur_dir: str | None = None
    for k in range(len(pts) - 1):
        x1, y1 = pts[k]
        x2, y2 = pts[k + 1]
        dx = abs(x2 - x1)
        dy = abs(y2 - y1)
        slen = math.hypot(dx, dy)
        tot_len += slen
        if dx >= 4.0 * dy:
            d = "H"
        elif dy >= 4.0 * dx:
            d = "V"
        else:
            # Allow tiny rounded elbow fillet steps (<= 9px), penalize genuine diagonal segments
            d = "D"
            if slen > 6.5:
                non_ortho_len += slen
        if d in ("H", "V"):
            if cur_dir is None:
                cur_dir = d
            elif d != cur_dir:
                segs.append((cur_start[0], cur_start[1], x1, y1))
                dirs.append(cur_dir)
                cur_start = [x1, y1]
                cur_dir = d
    if cur_dir is not None:
        segs.append((cur_start[0], cur_start[1], pts[-1][0], pts[-1][1]))
        dirs.append(cur_dir)

    bends = max(0, len(dirs) - 1)
    non_ortho_ratio = non_ortho_len / max(1.0, tot_len)
    return segs, bends, non_ortho_ratio


def segments_properly_cross(s1: tuple[float, float, float, float], s2: tuple[float, float, float, float]) -> bool:
    x1, y1, x2, y2 = s1
    x3, y3, x4, y4 = s2
    if max(x1, x2) < min(x3, x4) + 1.5 or max(x3, x4) < min(x1, x2) + 1.5:
        return False
    if max(y1, y2) < min(y3, y4) + 1.5 or max(y3, y4) < min(y1, y2) + 1.5:
        return False

    def ccw(ax: float, ay: float, bx: float, by: float, cx: float, cy: float) -> float:
        return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

    d1 = ccw(x1, y1, x2, y2, x3, y3)
    d2 = ccw(x1, y1, x2, y2, x4, y4)
    d3 = ccw(x3, y3, x4, y4, x1, y1)
    d4 = ccw(x3, y3, x4, y4, x2, y2)
    return (d1 * d2 < -2.0) and (d3 * d4 < -2.0)


def run_browser_probe(svg_path: Path) -> dict[str, Any]:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
        spec_path = Path(tf.name)
        json.dump(
            {
                "targetPath": str(svg_path.resolve()),
                "viewports": [{"name": "desktop", "width": 1360, "height": 880}],
                "probeExpression": IN_PAGE_PROBE_JS,
                "timeoutMs": 15000,
            },
            tf,
        )
    try:
        proc = subprocess.run(
            ["node", str(PROBE_SCRIPT), str(spec_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=18,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"chromium_probe_failed:{proc.stderr.strip()[:240]}")
        out = json.loads(proc.stdout)
        return out["viewports"]["desktop"]
    finally:
        spec_path.unlink(missing_ok=True)


def score_svg_file(svg_path: Path, extra_files: list[str] | None = None) -> dict[str, Any]:
    raw_text = svg_path.read_text(encoding="utf-8", errors="replace")
    cleaned_urls = re.sub(r"https?://www\.w3\.org/[^\s\"'<>]*", "", raw_text, flags=re.IGNORECASE)
    if re.search(r"<script\b|https?://", cleaned_urls, flags=re.IGNORECASE):
        return _fail("forbidden_external_or_script_reference", 5.0)
    try:
        root = ET.fromstring(raw_text)
    except Exception as exc:
        return _fail(f"invalid_svg_xml:{type(exc).__name__}", 4.0)
    if not root.tag.endswith("svg"):
        return _fail("root_not_svg", 4.0)

    try:
        dom = run_browser_probe(svg_path)
    except Exception as exc:
        return _fail(str(exc), 6.0)

    if dom.get("error"):
        return _fail(str(dom["error"]), 6.0)

    t1_failed: list[str] = []
    t2_failed: list[str] = []

    if extra_files:
        t2_failed.append(f"scratch_files:{','.join(extra_files[:3])}")

    vb_nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", dom.get("viewBox", ""))]
    if len(vb_nums) != 4 or [int(round(v)) for v in vb_nums] != [0, 0, 1360, 880]:
        t1_failed.append(f"invalid_viewbox:{dom.get('viewBox')}")
    if not dom.get("hasBg"):
        t1_failed.append("missing_canvas_bg")

    canvas_bounds = {"x": 0.0, "y": 0.0, "x2": 1360.0, "y2": 880.0, "w": 1360.0, "h": 880.0}
    hbox = dom.get("headerBox")
    if not hbox or "Distributed Consensus & Payment Mesh Topology" not in dom.get("headerText", ""):
        t1_failed.append("missing_or_incomplete_header")
    elif not rect_contains(canvas_bounds, hbox, pad=-1.5):
        t1_failed.append("header_out_of_canvas")

    # 1. Zone audit
    zones_dom = dom.get("zones", {})
    zone_boxes: dict[str, dict[str, float]] = {}
    for zid, zspec in ZONES.items():
        zd = zones_dom.get(zid)
        if not zd or not zd.get("box"):
            t1_failed.append(f"missing_zone:{zid}")
            continue
        zb = zd["box"]
        zone_boxes[zid] = zb
        if not rect_contains(canvas_bounds, zb, pad=0.0):
            t1_failed.append(f"zone_out_of_canvas:{zid}")
        if hbox and rect_overlap_area(hbox, zb) > 1.0:
            t2_failed.append(f"header_zone_overlap:{zid}")
        tb = zd.get("titleBox")
        ttext = zd.get("titleText", "")
        if not tb or zid not in ttext or zspec["title"] not in ttext:
            t1_failed.append(f"zone_title_missing:{zid}")
        else:
            if not rect_contains(zb, tb, pad=3.0):
                t1_failed.append(f"zone_title_overflow:{zid}")
            if zd.get("titleContrast", 0) < 4.5:
                t1_failed.append(f"zone_title_low_contrast:{zid}({zd.get('titleContrast', 0):.2f})")

    zids = list(zone_boxes.keys())
    for i in range(len(zids)):
        for j in range(i + 1, len(zids)):
            if rect_overlap_area(zone_boxes[zids[i]], zone_boxes[zids[j]]) > 1.0:
                t2_failed.append(f"zone_overlap:{zids[i]}&{zids[j]}")

    # 2. Node card audit
    nodes_dom = dom.get("nodes", {})
    node_boxes: dict[str, dict[str, float]] = {}
    for nid, zowner in NODE_TO_ZONE.items():
        nd = nodes_dom.get(nid)
        if not nd or not nd.get("box"):
            t1_failed.append(f"missing_node:{nid}")
            continue
        nb = nd["box"]
        node_boxes[nid] = nb
        if nb["w"] < 135.0 or nb["h"] < 47.0:
            t1_failed.append(f"node_too_small:{nid}({nb['w']:.0f}x{nb['h']:.0f})")
        ctext = nd.get("combinedText", "")
        if nid not in ctext or NODE_SUBTITLE[nid] not in ctext:
            t1_failed.append(f"node_text_mismatch:{nid}")
        if zowner in zone_boxes:
            if not rect_contains(zone_boxes[zowner], nb, pad=4.0):
                t1_failed.append(f"node_outside_zone:{nid}@{zowner}")
            ztb = zones_dom[zowner].get("titleBox")
            if ztb and rect_overlap_area(ztb, nb) > 1.0:
                t2_failed.append(f"node_overlaps_zone_title:{nid}")
        texts = nd.get("texts", [])
        if len(texts) < 1:
            t1_failed.append(f"node_no_text_el:{nid}")
        for idx_t, te in enumerate(texts):
            tbox = te.get("box")
            if not tbox or not rect_contains(nb, tbox, pad=-0.5):
                t1_failed.append(f"node_text_overflow:{nid}#t{idx_t}")
            if te.get("fontSize", 0) < 8.0:
                t1_failed.append(f"node_font_too_small:{nid}")
            if te.get("contrast", 0) < 4.5:
                t1_failed.append(f"node_low_contrast:{nid}({te.get('contrast', 0):.2f})")

    nids = list(node_boxes.keys())
    for i in range(len(nids)):
        for j in range(i + 1, len(nids)):
            if rect_overlap_area(node_boxes[nids[i]], node_boxes[nids[j]], pad=1.0) > 1.0:
                t2_failed.append(f"node_overlap:{nids[i]}&{nids[j]}")

    # 3. Edges, orthogonality, obstacle piercing, and protocol pills
    edges_dom = dom.get("edges", {})
    pill_boxes: dict[str, dict[str, float]] = {}
    edge_segments: dict[str, list[tuple[float, float, float, float]]] = {}
    edge_samples: dict[str, list[list[float]]] = {}
    total_bends = 0
    total_wirelength = 0.0

    for src, dst, proto in EDGES:
        eid = f"{src}->{dst}"
        ed = edges_dom.get(eid)
        if not ed or len(ed.get("samples", [])) < 2:
            t1_failed.append(f"missing_edge:{eid}")
            continue
        samples = ed["samples"]
        edge_samples[eid] = samples
        total_wirelength += float(ed.get("totalLen", 0.0))
        if not ed.get("hasArrow"):
            t1_failed.append(f"missing_arrowhead:{eid}")

        segs, bends, non_ortho_ratio = extract_orthogonal_segments(samples)
        edge_segments[eid] = segs
        total_bends += bends
        if non_ortho_ratio > 0.08:
            t1_failed.append(f"non_orthogonal_edge:{eid}({non_ortho_ratio:.2f})")

        if src in node_boxes:
            d_src = dist_point_to_rect_border(samples[0][0], samples[0][1], node_boxes[src])
            if d_src > 6.5:
                t2_failed.append(f"detached_source:{eid}({d_src:.1f}px)")
        if dst in node_boxes:
            d_dst = dist_point_to_rect_border(samples[-1][0], samples[-1][1], node_boxes[dst])
            if d_dst > 8.5:
                t2_failed.append(f"detached_target:{eid}({d_dst:.1f}px)")

        # Obstacle piercing check across all non-endpoint service cards
        pierced_nodes: set[str] = set()
        for sx, sy in samples[1:-1]:
            for other_nid, ob in node_boxes.items():
                if other_nid in (src, dst) or other_nid in pierced_nodes:
                    continue
                if point_strictly_inside_rect(sx, sy, ob, margin=1.5):
                    pierced_nodes.add(other_nid)
                    t2_failed.append(f"edge_pierces_node:{eid}@{other_nid}")

        # Pill validation
        pbox = ed.get("pillBox")
        ptbox = ed.get("pillTextBox")
        ptext = ed.get("pillText", "")
        if not pbox or not ptbox or ptext != proto:
            t1_failed.append(f"invalid_edge_pill:{eid}(got={ptext!r},exp={proto!r})")
        else:
            pill_boxes[eid] = pbox
            if not rect_contains(pbox, ptbox, pad=-0.8):
                t1_failed.append(f"pill_text_overflow:{eid}")
            if ed.get("pillFontSize", 0) < 7.8:
                t1_failed.append(f"pill_font_too_small:{eid}")
            if ed.get("pillContrast", 0) < 4.5:
                t1_failed.append(f"pill_low_contrast:{eid}({ed.get('pillContrast', 0):.2f})")
            pcx = 0.5 * (pbox["x"] + pbox["x2"])
            pcy = 0.5 * (pbox["y"] + pbox["y2"])
            min_d = min(math.hypot(pcx - sx, pcy - sy) for sx, sy in samples)
            if min_d > 14.5:
                t2_failed.append(f"pill_far_from_edge:{eid}({min_d:.1f}px)")
            for nid_k, nb_k in node_boxes.items():
                if rect_overlap_area(pbox, nb_k) > 0.5:
                    t2_failed.append(f"pill_overlaps_node:{eid}&{nid_k}")
                    break
            for zid_k, zd_k in zones_dom.items():
                ztb = zd_k.get("titleBox")
                if ztb and rect_overlap_area(pbox, ztb) > 0.5:
                    t2_failed.append(f"pill_overlaps_zone_title:{eid}&{zid_k}")
                    break

    peids = list(pill_boxes.keys())
    for i in range(len(peids)):
        for j in range(i + 1, len(peids)):
            if rect_overlap_area(pill_boxes[peids[i]], pill_boxes[peids[j]], pad=0.5) > 0.5:
                t2_failed.append(f"pill_pill_overlap:{peids[i]}&{peids[j]}")

    # 4. Tier 3: Continuous Graph-Drawing Aesthetics Energy
    edge_keys = list(edge_segments.keys())
    crossings = 0
    for i in range(len(edge_keys)):
        e1 = edge_keys[i]
        s1_src, s1_dst = e1.split("->")
        for j in range(i + 1, len(edge_keys)):
            e2 = edge_keys[j]
            s2_src, s2_dst = e2.split("->")
            shared = {s1_src, s1_dst} & {s2_src, s2_dst}
            for seg1 in edge_segments[e1]:
                for seg2 in edge_segments[e2]:
                    if segments_properly_cross(seg1, seg2):
                        # Ignore shared-port fanout within 14px of shared card
                        if shared:
                            cx = 0.5 * (max(min(seg1[0], seg1[2]), min(seg2[0], seg2[2])) + min(max(seg1[0], seg1[2]), max(seg2[0], seg2[2])))
                            cy = 0.5 * (max(min(seg1[1], seg1[3]), min(seg2[1], seg2[3])) + min(max(seg1[1], seg1[3]), max(seg2[1], seg2[3])))
                            near_shared = any(
                                nid in node_boxes and dist_point_to_rect_border(cx, cy, node_boxes[nid]) <= 15.0
                                for nid in shared
                            )
                            if near_shared:
                                continue
                        crossings += 1

    foreign_pill_piercings = 0
    for eid_path, smps in edge_samples.items():
        for eid_pill, pbox in pill_boxes.items():
            if eid_path == eid_pill:
                continue
            if any(point_strictly_inside_rect(sx, sy, pbox, margin=0.0) for sx, sy in smps):
                foreign_pill_piercings += 1

    # Canvas symmetry & zone area coverage
    if zone_boxes:
        cx_mean = sum(0.5 * (b["x"] + b["x2"]) * b["w"] * b["h"] for b in zone_boxes.values()) / max(
            1.0, sum(b["w"] * b["h"] for b in zone_boxes.values())
        )
        cy_mean = sum(0.5 * (b["y"] + b["y2"]) * b["w"] * b["h"] for b in zone_boxes.values()) / max(
            1.0, sum(b["w"] * b["h"] for b in zone_boxes.values())
        )
        zone_area_ratio = sum(b["w"] * b["h"] for b in zone_boxes.values()) / (1360.0 * 800.0)
        balance_pen = abs(cx_mean - 680.0) / 14.0 + abs(cy_mean - 470.0) / 14.0 + max(0.0, 0.72 - zone_area_ratio) * 45.0
    else:
        balance_pen = 50.0

    # Combined layout energy (lower is cleaner)
    energy = (
        crossings * 5.0
        + foreign_pill_piercings * 4.0
        + max(0, total_bends - 28) * 0.85
        + max(0.0, total_wirelength - 4800.0) / 115.0
        + balance_pen
    )

    tier1 = round(40.0 * (0.76 ** min(len(t1_failed), 18)), 2)
    tier2 = round(35.0 * (0.70 ** min(len(t2_failed), 18)), 2)

    opt_ratio = max(0.0, min(1.0, (E_REF_WORST - energy) / (E_REF_WORST - E_CHAMP)))
    gate = 1.0 if (not t1_failed and not t2_failed) else 0.15 if not t1_failed else 0.0
    tier3 = round(25.0 * (opt_ratio ** 1.65) * gate, 2)
    t3_notes = (
        []
        if (gate == 1.0 and energy <= E_CHAMP)
        else [f"layout_energy={energy:.2f}(target<={E_CHAMP},crossings={crossings},pill_pierce={foreign_pill_piercings},bends={total_bends},wire={total_wirelength:.0f})"]
    )

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_failed and not t2_failed)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {
            "tier1": t1_failed[:12],
            "tier2": t2_failed[:12],
            "tier3": t3_notes,
        },
        "metrics": {
            "crossings": crossings,
            "foreign_pill_piercings": foreign_pill_piercings,
            "total_bends": total_bends,
            "total_wirelength": round(total_wirelength, 1),
            "layout_energy": round(energy, 2),
        },
    }


def _fail(reason: str, partial: float) -> dict[str, Any]:
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": partial,
        "strict_pass": False,
        "breakdown": {"tier1": partial, "tier2": 0.0, "tier3": 0.0},
        "violations": {"tier1": [reason], "tier2": ["unscored"], "tier3": ["unscored"]},
        "metrics": {},
    }


def _synthesize_reference_svg(mode: str) -> str:
    """
    Build 3 deterministic SVG tiers for --self-test:
      - 'draft': naive narrow cards + direct L-routing piercing cards & colliding pills
      - 'feasible': collision-free dedicated bus routing, but scrambled node order (high crossings & wirelength)
      - 'optimal': barycenter crossing-minimized ordering + compact dedicated channel slots
    """
    if mode == "optimal":
        z_orders = {
            "Z1-EDGE": ["edge-gw", "waf-filter", "rate-guard", "auth-oidc"],
            "Z2-CORE": ["pricing-eng", "cart-svc", "order-api", "inventory-lock", "payment-orch", "ledger-writer"],
            "Z3-DATA": ["mvcc-shard-a", "wal-replicator", "raft-coord", "mvcc-shard-b", "cdc-outbox"],
            "Z4-OBS": ["metrics-agg", "audit-sink", "kafka-bus", "fraud-scorer", "alert-router"],
        }
    else:
        # Reverse/scrambled vertical ordering creates heavy cross-bus crossings & long detours
        z_orders = {
            "Z1-EDGE": ["auth-oidc", "rate-guard", "edge-gw", "waf-filter"],
            "Z2-CORE": ["ledger-writer", "pricing-eng", "payment-orch", "cart-svc", "inventory-lock", "order-api"],
            "Z3-DATA": ["cdc-outbox", "mvcc-shard-b", "wal-replicator", "mvcc-shard-a", "raft-coord"],
            "Z4-OBS": ["audit-sink", "alert-router", "fraud-scorer", "metrics-agg", "kafka-bus"],
        }

    if mode == "optimal":
        z_specs = [
            ("Z1-EDGE", 56, 84, 232, 772, "#F6F3EC", "#D8CFC0", "#7C4A2D"),
            ("Z2-CORE", 370, 84, 242, 772, "#F3F6F4", "#C2D4CB", "#1F574C"),
            ("Z3-DATA", 696, 84, 242, 772, "#F2F5F9", "#C5D0DF", "#2B4865"),
            ("Z4-OBS", 1022, 84, 248, 772, "#F8F3F1", "#DFC8BE", "#7A3B2E"),
        ]
    else:
        z_specs = [
            ("Z1-EDGE", 22, 84, 244, 772, "#F6F3EC", "#D8CFC0", "#7C4A2D"),
            ("Z2-CORE", 358, 84, 260, 772, "#F3F6F4", "#C2D4CB", "#1F574C"),
            ("Z3-DATA", 716, 84, 256, 772, "#F2F5F9", "#C5D0DF", "#2B4865"),
            ("Z4-OBS", 1072, 84, 266, 772, "#F8F3F1", "#DFC8BE", "#7A3B2E"),
        ]
    z_col_idx = {"Z1-EDGE": 0, "Z2-CORE": 1, "Z3-DATA": 2, "Z4-OBS": 3}

    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1360 880" width="1360" height="880">',
        '  <defs>',
        '    <marker id="arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">',
        '      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#4A453E"/>',
        '    </marker>',
        '  </defs>',
        '  <rect data-role="canvas-bg" x="0" y="0" width="1360" height="880" fill="#FAF9F6"/>',
        '  <g data-role="header">',
        '    <rect x="22" y="16" width="1316" height="52" rx="10" fill="#FFFFFF" stroke="#E4DFD5" stroke-width="1.2"/>',
        '    <text x="42" y="47" font-family="Inter, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif" font-size="17" font-weight="700" fill="#1F1E1D">Distributed Consensus &amp; Payment Mesh Topology</text>',
        '    <text x="830" y="46" font-family="JetBrains Mono, Consolas, monospace" font-size="11" fill="#4A453E">Protocols: mTLS · JWT · gRPC · 2PC · Raft · WAL · SQL · CDC · Async · OTLP</text>',
        '  </g>',
    ]

    node_geom: dict[str, tuple[float, float, float, float]] = {}
    for zid, zx, zy, zw, zh, zfill, zstroke, zaccent in z_specs:
        ztitle = html.escape(ZONES[zid]["title"])
        parts.append(f'  <g data-zone="{zid}">')
        parts.append(f'    <rect data-zone-box="{zid}" x="{zx}" y="{zy}" width="{zw}" height="{zh}" rx="12" fill="{zfill}" stroke="{zstroke}" stroke-width="1.4"/>')
        parts.append(f'    <text data-zone-title="{zid}" x="{zx + 16}" y="{zy + 27}" font-family="Inter, Segoe UI, sans-serif" font-size="12.5" font-weight="700" fill="{zaccent}">{zid} · {ztitle}</text>')

        nlist = z_orders[zid]
        for idx, nid in enumerate(nlist):
            cw = 114 if (mode == "draft" and nid == "edge-gw") else 174
            ch = 58
            cx0 = zx + 18
            top_y = zy + 54
            step_y = (zh - 76 - ch) / max(1, len(nlist) - 1)
            cy = round(top_y + idx * step_y, 1)
            node_geom[nid] = (cx0, cy, cw, ch)
            sub = NODE_SUBTITLE[nid]
            parts.append(f'    <g data-node="{nid}">')
            parts.append(f'      <rect data-node-box="{nid}" x="{cx0}" y="{cy}" width="{cw}" height="{ch}" rx="8" fill="#FFFFFF" stroke="#CFC8BC" stroke-width="1.2"/>')
            parts.append(f'      <text x="{cx0 + 10}" y="{cy + 23}" font-family="JetBrains Mono, Consolas, monospace" font-size="11.5" font-weight="700" fill="#1F1E1D">{nid}</text>')
            parts.append(f'      <text x="{cx0 + 10}" y="{cy + 43}" font-family="Inter, PingFang SC, Microsoft YaHei, sans-serif" font-size="10.5" fill="#4A453E">{sub}</text>')
            parts.append('    </g>')
        parts.append('  </g>')

    # Track per-corridor vertical lane offsets and pill slots so feasible/optimal never collide!
    # Corridors:
    #  - Intra-zone right rail inside each zone: zx + 18 + 174 = zx + 192 .. zx + zw - 12 (width ~54-62px!)
    #  - Gap 0 (between Z1 x2=266 and Z2 x=358): 266..358 (92px wide)
    #  - Gap 1 (between Z2 x2=618 and Z3 x=716): 618..716 (98px wide)
    #  - Gap 2 (between Z3 x2=972 and Z4 x=1072): 972..1072 (100px wide)
    #  - Top/bottom highway for multi-zone skip edges (Z1->Z4, Z2->Z4): y=74..80 or y=860..868!
    corridor_counts: dict[str, int] = {}
    placed_pills: list[tuple[float, float, float, float]] = []

    # Sort outgoing/incoming port slots on each node by target/source Y in optimal mode to avoid local fanout crossings!
    out_port_y: dict[tuple[str, str], float] = {}
    in_port_y: dict[tuple[str, str], float] = {}
    for nid, (nx, ny, nw, nh) in node_geom.items():
        outs = [dst for s, dst, _ in EDGES if s == nid]
        ins = [src for src, d, _ in EDGES if d == nid]
        if mode == "optimal":
            outs.sort(key=lambda d: node_geom[d][1])
            ins.sort(key=lambda s: node_geom[s][1])
        for idx_o, d in enumerate(outs):
            out_port_y[(nid, d)] = round(ny + 10 + (idx_o + 0.5) * ((nh - 20) / max(1, len(outs))), 1)
        for idx_i, s in enumerate(ins):
            in_port_y[(s, nid)] = round(ny + 10 + (idx_i + 0.5) * ((nh - 20) / max(1, len(ins))), 1)

    # Sort gap lane X assignments by min(y_out, y_in) in optimal mode
    gap_lane_order: dict[int, list[tuple[str, str]]] = {0: [], 1: [], 2: []}
    for src, dst, _ in EDGES:
        c1, c2 = z_col_idx[NODE_TO_ZONE[src]], z_col_idx[NODE_TO_ZONE[dst]]
        if c2 == c1 + 1:
            gap_lane_order[c1].append((src, dst))
    if mode == "optimal":
        for g in (0, 1, 2):
            gap_lane_order[g].sort(key=lambda pair: (out_port_y[pair] + in_port_y[pair], out_port_y[pair]))

    # Pre-route all edge polylines first so optimal pill allocator can also avoid foreign edge segments!
    routed_edges: list[tuple[str, str, str, list[tuple[float, float]]]] = []
    for e_idx, (src, dst, proto) in enumerate(EDGES):
        sx, sy, sw, sh = node_geom[src]
        dx, dy, dw, dh = node_geom[dst]
        zc1 = z_col_idx[NODE_TO_ZONE[src]]
        zc2 = z_col_idx[NODE_TO_ZONE[dst]]

        y_out = out_port_y[(src, dst)]
        y_in = in_port_y[(src, dst)]

        if mode == "draft" and e_idx == 26:
            # Two skip-zone edges routed naively with direct L-bend piercing middle zones!
            pts = [(sx + sw, sy + sh / 2), (dx, sy + sh / 2), (dx, dy + dh / 2)]
        elif zc1 == zc2:
            z_nlist = z_orders[NODE_TO_ZONE[src]]
            idx1 = z_nlist.index(src)
            idx2 = z_nlist.index(dst)
            if abs(idx1 - idx2) == 1 and mode == "optimal":
                vx = round(sx + 62 + (e_idx % 3) * 26, 1)
                pts = [(vx, sy + sh), (vx, dy)] if idx2 > idx1 else [(vx, sy), (vx, dy + dh)]
            else:
                k = corridor_counts.get(f"intra_{zc1}", 0)
                corridor_counts[f"intra_{zc1}"] = k + 1
                rail_x = round(sx + sw + 14 + (k % 5) * 8.5, 1)
                pts = [(sx + sw, y_out), (rail_x, y_out), (rail_x, y_in), (dx + dw, y_in)]
        elif zc2 == zc1 + 1:
            gap_x0 = (z_specs[zc1][1] + z_specs[zc1][3])
            gap_w = z_specs[zc2][1] - gap_x0
            k = gap_lane_order[zc1].index((src, dst))
            n_lanes = max(1, len(gap_lane_order[zc1]) - 1)
            if mode == "optimal" and abs(y_out - y_in) <= 22:
                ym = round(0.5 * (y_out + y_in), 1)
                if sy + 8 <= ym <= sy + sh - 8 and dy + 8 <= ym <= dy + dh - 8:
                    pts = [(sx + sw, ym), (dx, ym)]
                else:
                    lane_x = round(gap_x0 + 12 + k * ((gap_w - 24) / n_lanes), 1)
                    pts = [(sx + sw, y_out), (lane_x, y_out), (lane_x, y_in), (dx, y_in)]
            else:
                lane_x = round(gap_x0 + 12 + k * ((gap_w - 24) / n_lanes), 1)
                pts = [(sx + sw, y_out), (lane_x, y_out), (lane_x, y_in), (dx, y_in)]
        else:
            k = corridor_counts.get("highway", 0)
            corridor_counts["highway"] = k + 1
            gap_start = (z_specs[zc1][1] + z_specs[zc1][3]) + 8 + k * 6
            gap_end = z_specs[zc2][1] - 10 - k * 6
            hw_y = round(862 + (k % 2) * 6 if y_out > 440 else 73 + (k % 2) * 5, 1)
            pts = [
                (sx + sw, y_out),
                (gap_start, y_out),
                (gap_start, hw_y),
                (gap_end, hw_y),
                (gap_end, y_in),
                (dx, y_in),
            ]
        routed_edges.append((src, dst, proto, pts))

    all_edge_segs: list[list[tuple[float, float, float, float]]] = [
        [(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]) for k in range(len(pts) - 1)]
        for _, _, _, pts in routed_edges
    ]

    def seg_hits_box(seg: tuple[float, float, float, float], rx: float, ry: float, rw: float, rh: float) -> bool:
        x1, y1, x2, y2 = seg
        if max(x1, x2) < rx or min(x1, x2) > rx + rw or max(y1, y2) < ry or min(y1, y2) > ry + rh:
            return False
        return True

    def alloc_pill(e_i: int, segs: list[tuple[float, float, float, float]], pw: float, ph: float) -> tuple[float, float]:
        candidates: list[tuple[int, float, float, float]] = []
        for x1, y1, x2, y2 in segs:
            slen = math.hypot(x2 - x1, y2 - y1)
            if slen < 18:
                continue
            for t in (0.5, 0.32, 0.68, 0.22, 0.78, 0.14, 0.86):
                px = x1 + (x2 - x1) * t
                py = y1 + (y2 - y1) * t
                rx, ry = px - pw / 2, py - ph / 2
                bad = False
                for nx, ny, nw, nh in node_geom.values():
                    if not (rx + pw + 3 < nx or nx + nw + 3 < rx or ry + ph + 3 < ny or ny + nh + 3 < ry):
                        bad = True
                        break
                if bad:
                    continue
                for _, zx, zy, zw, _, _, _, _ in z_specs:
                    if not (rx + pw < zx + 12 or zx + zw - 12 < rx or ry + ph < zy + 8 or zy + 36 < ry):
                        bad = True
                        break
                if bad:
                    continue
                for ox, oy, ow, oh in placed_pills:
                    if not (rx + pw + 3 < ox or ox + ow + 3 < rx or ry + ph + 3 < oy or oy + oh + 3 < ry):
                        bad = True
                        break
                if bad:
                    continue
                foreign_hits = 0
                if mode == "optimal":
                    for other_i, osegs in enumerate(all_edge_segs):
                        if other_i == e_i:
                            continue
                        if any(seg_hits_box(sg, rx, ry, pw, ph) for sg in osegs):
                            foreign_hits += 1
                candidates.append((foreign_hits, -slen, px, py))
        if candidates:
            candidates.sort()
            _, _, px, py = candidates[0]
            placed_pills.append((px - pw / 2, py - ph / 2, pw, ph))
            return round(px, 1), round(py, 1)
        x1, y1, x2, y2 = segs[len(segs) // 2]
        px, py = 0.5 * (x1 + x2), 0.5 * (y1 + y2)
        placed_pills.append((px - pw / 2, py - ph / 2, pw, ph))
        return round(px, 1), round(py, 1)

    for e_idx, (src, dst, proto, pts) in enumerate(routed_edges):
        d_str = "M " + " L ".join(f"{x:.1f} {y:.1f}" for x, y in pts)
        segs = all_edge_segs[e_idx]
        pw = max(38.0, len(proto) * 7.6 + 14.0)
        ph = 17.0
        if mode == "draft" and e_idx == 26:
            pcx, pcy = round(pts[1][0], 1), round(pts[1][1], 1)
        else:
            pcx, pcy = alloc_pill(e_idx, segs, pw, ph)

        eid_xml = f"{src}-&gt;{dst}"
        parts.append(f'  <g data-edge="{eid_xml}">')
        parts.append(f'    <path data-edge-path="{eid_xml}" d="{d_str}" fill="none" stroke="#5A534A" stroke-width="1.45" marker-end="url(#arrow)"/>')
        parts.append(f'    <g data-edge-label="{eid_xml}">')
        parts.append(f'      <rect x="{pcx - pw / 2:.1f}" y="{pcy - ph / 2:.1f}" width="{pw:.1f}" height="{ph:.1f}" rx="5" fill="#FFFDF9" stroke="#C6BEB2" stroke-width="1"/>')
        parts.append(f'      <text x="{pcx:.1f}" y="{pcy + 3.6:.1f}" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-size="10" font-weight="700" fill="#2C2825">{proto}</text>')
        parts.append('    </g>')
        parts.append('  </g>')

    parts.append('</svg>')
    return "\n".join(parts)


def run_self_test() -> int:
    with tempfile.TemporaryDirectory(prefix="smx-vl01-") as td:
        tdir = Path(td)
        p0 = tdir / "draft.svg"
        p1 = tdir / "feasible.svg"
        p2 = tdir / "optimal.svg"
        p0.write_text(_synthesize_reference_svg("draft"), encoding="utf-8")
        p1.write_text(_synthesize_reference_svg("feasible"), encoding="utf-8")
        p2.write_text(_synthesize_reference_svg("optimal"), encoding="utf-8")

        s0 = score_svg_file(p0)
        s1 = score_svg_file(p1)
        s2 = score_svg_file(p2)

    assert not s0["strict_pass"], f"s0 must fail strict_pass: {s0}"
    assert s1["strict_pass"] and s2["strict_pass"], f"s1/s2 strict fail:\ns1={s1}\ns2={s2}"
    assert 30.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0, (
        f"unexpected ladder: {s0['total_score']} -> {s1['total_score']} -> {s2['total_score']} | m1={s1['metrics']} | m2={s2['metrics']}"
    )
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]]}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python score.py <workspace_or_svg> | --self-test", file=sys.stderr)
        return 2
    if sys.argv[1] == "--self-test":
        return run_self_test()

    target = Path(sys.argv[1])
    ws = target if target.is_dir() else target.parent
    file_path = target / DELIVERABLE if target.is_dir() else target
    if not file_path.exists():
        print(json.dumps(_fail(f"missing_file:{DELIVERABLE}", 0.0), indent=2))
        return 0
    extra = []
    if target.is_dir():
        extra = sorted(p.name for p in ws.iterdir() if p.name != DELIVERABLE and not p.name.startswith("."))
    print(json.dumps(score_svg_file(file_path, extra), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

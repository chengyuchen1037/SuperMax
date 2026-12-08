#!/usr/bin/env python3
"""
SuperMax Benchmark Deterministic Scorer: vl-02-telemetry-board
0 LLM tokens. Renders `./telemetry_dashboard.html` in headless Chromium across
TWO viewports (`1360x880` desktop & `760x1024` compact tablet) via
`bench/lib/chromium-dom-probe.mjs`, verifying zero horizontal overflow, zero
text/SVG label collisions, WCAG 2.1 >= 4.5:1 contrast, exact 12x24 telemetry
dataset numerical & pixel-geometry fidelity, and multi-viewport layout ergonomics.

Usage:
  python score.py <workspace_dir_or_html_file>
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
from pathlib import Path
from typing import Any

TASK_ID = "vl-02-telemetry-board"
DOMAIN = "visual_layout"
DELIVERABLE = "telemetry_dashboard.html"

PROBE_SCRIPT = Path(__file__).resolve().parents[2] / "lib" / "chromium-dom-probe.mjs"

NAMES = [
    "edge-proxy",
    "auth-token",
    "checkout-api",
    "pricing-calc",
    "stock-ledger",
    "pay-router",
    "fraud-engine",
    "raft-journal",
    "kv-storage",
    "cdc-streamer",
    "search-index",
    "notify-worker",
]
REGIONS = ["us-east", "eu-west", "ap-south"]
WAVE = [42, 36, 33, 31, 34, 44, 58, 74, 88, 96, 102, 108, 105, 112, 118, 115, 109, 104, 98, 91, 82, 70, 56, 48]


def compute_dataset() -> dict[str, Any]:
    services: dict[str, dict[str, Any]] = {}
    rps_mat: dict[int, list[int]] = {}
    cost_mat: dict[int, list[int]] = {}
    p99_mat: dict[int, list[int]] = {}

    for i in range(1, 13):
        sid = f"S{i:02d}"
        name = NAMES[i - 1]
        region = REGIONS[(i - 1) % 3]
        slo = 25 + ((i * 7) % 5) * 10
        base_lat = 16 + ((i * 13 + 5) % 28)

        rps_h: list[int] = []
        cost_h: list[int] = []
        p99_h: list[int] = []
        for h in range(24):
            r = int((220 + ((i * 97 + 31) % 480)) * WAVE[h] // 100)
            c = int(r * (14 + (i % 5) * 3) // 100) + 8 + (i % 4) * 2
            spike = 19 if (i in (3, 6, 8) and 13 <= h <= 16) else (11 if (i in (5, 10) and 9 <= h <= 11) else 0)
            lat = base_lat + int((WAVE[h] * (4 + (i % 4))) // 40) + spike
            rps_h.append(r)
            cost_h.append(c)
            p99_h.append(lat)

        rps_mat[i] = rps_h
        cost_mat[i] = cost_h
        p99_mat[i] = p99_h

        c24 = sum(cost_h)
        pk_rps = max(rps_h)
        mean_p99 = round(sum(p99_h) / 24.0, 1)
        breaches = sum(1 for v in p99_h if v > slo)
        status = "CRITICAL" if breaches >= 4 else ("WARNING" if breaches >= 1 else "HEALTHY")
        services[sid] = {
            "id": sid,
            "idx": i,
            "name": name,
            "region": region,
            "slo_ms": slo,
            "cost_24h": c24,
            "peak_rps": pk_rps,
            "mean_p99": mean_p99,
            "breach_hours": breaches,
            "status": status,
        }

    hourly_cost = [sum(cost_mat[i][h] for i in range(1, 13)) for h in range(24)]
    hourly_rps = [sum(rps_mat[i][h] for i in range(1, 13)) for h in range(24)]
    hourly_p99 = [
        round(sum(p99_mat[i][h] * rps_mat[i][h] for i in range(1, 13)) / hourly_rps[h], 1)
        for h in range(24)
    ]

    ranked_sids = [
        s["id"]
        for s in sorted(services.values(), key=lambda x: (-x["cost_24h"], x["id"]))
    ]

    return {
        "services": services,
        "ranked_sids": ranked_sids,
        "hourly_cost": hourly_cost,
        "hourly_p99": hourly_p99,
        "total_spend_24h": sum(hourly_cost),
        "peak_hourly_rps": max(hourly_rps),
        "fleet_mean_p99": round(sum(hourly_p99) / 24.0, 1),
        "total_breach_svc_hours": sum(s["breach_hours"] for s in services.values()),
    }


DATA = compute_dataset()

IN_PAGE_PROBE_JS = r"""
(vp) => {
  const docEl = document.documentElement;
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  const scrollW = docEl.scrollWidth;
  const scrollH = Math.max(docEl.scrollHeight, document.body ? document.body.scrollHeight : 0);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = 1;
  const colorCtx = colorCanvas.getContext('2d');

  function parseColor(str) {
    if (!str || str === 'none' || str === 'transparent') return [0, 0, 0, 0];
    const m = str.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = str;
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  function blendOver(fg, bg) {
    const a = fg[3];
    if (a >= 0.999) return [fg[0], fg[1], fg[2], 1];
    if (a <= 0.001) return bg;
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }

  function splitTopLevelCommas(s) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        parts.push(s.slice(start, i).trim());
        start = i + 1;
      }
    }
    const tail = s.slice(start).trim();
    if (tail) parts.push(tail);
    return parts;
  }

  function parseGradientLayer(layerStr) {
    if (!layerStr || !/gradient\s*\(/i.test(layerStr)) return null;
    const matches = layerStr.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}|\btransparent\b/gi);
    if (!matches || matches.length === 0) return null;
    let sumR = 0, sumG = 0, sumB = 0, sumA = 0, count = 0;
    for (const token of matches) {
      const c = token.toLowerCase() === 'transparent' ? [0, 0, 0, 0] : parseColor(token);
      const a = c[3];
      sumR += c[0] * a;
      sumG += c[1] * a;
      sumB += c[2] * a;
      sumA += a;
      count++;
    }
    if (count === 0) return null;
    const avgA = sumA / count;
    if (avgA <= 0.001) return [0, 0, 0, 0];
    return [sumR / sumA, sumG / sumA, sumB / sumA, avgA];
  }

  function parseSvgFill(fillStr) {
    if (!fillStr || fillStr === 'none') return [0, 0, 0, 0];
    const gm = fillStr.match(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/i);
    if (gm) {
      const gradEl = document.getElementById(gm[1]);
      if (gradEl) {
        const stops = Array.from(gradEl.querySelectorAll('stop'));
        if (stops.length > 0) {
          let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
          for (const st of stops) {
            const scs = getComputedStyle(st);
            const c = parseColor(scs.stopColor || st.getAttribute('stop-color') || '#000');
            const op = parseFloat(scs.stopOpacity || st.getAttribute('stop-opacity') || '1');
            const a = c[3] * (Number.isFinite(op) ? op : 1);
            sumR += c[0] * a;
            sumG += c[1] * a;
            sumB += c[2] * a;
            sumA += a;
          }
          const avgA = sumA / stops.length;
          if (avgA <= 0.001) return [0, 0, 0, 0];
          return [sumR / sumA, sumG / sumA, sumB / sumA, avgA];
        }
      }
      return [0, 0, 0, 0];
    }
    return parseColor(fillStr);
  }

  const rootScheme = (getComputedStyle(docEl).colorScheme || '').toLowerCase();
  const rootCanvasBg = rootScheme.includes('dark') && !rootScheme.startsWith('light')
    ? [18, 18, 18, 1]
    : [255, 255, 255, 1];

  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    let opaqueReached = false;
    while (cur && cur.nodeType === 1 && !opaqueReached) {
      const cs = getComputedStyle(cur);
      const elOp = parseFloat(cs.opacity || '1');
      const opFactor = Number.isFinite(elOp) ? Math.max(0, Math.min(1, elOp)) : 1;
      const isSvg = cur.namespaceURI === 'http://www.w3.org/2000/svg';
      if (isSvg && cur.tagName.toLowerCase() !== 'svg' && cur.tagName.toLowerCase() !== 'text' && cur.tagName.toLowerCase() !== 'tspan') {
        const f = cs.fill && cs.fill !== 'none' ? parseSvgFill(cs.fill) : [0, 0, 0, 0];
        const fOp = parseFloat(cs.fillOpacity || '1');
        const fa = f[3] * (Number.isFinite(fOp) ? fOp : 1) * opFactor;
        if (fa > 0.01) {
          layers.push([f[0], f[1], f[2], fa]);
          if (fa >= 0.99) break;
        }
      }
      if (cs.backgroundImage && cs.backgroundImage !== 'none') {
        for (const rawLayer of splitTopLevelCommas(cs.backgroundImage)) {
          const gl = parseGradientLayer(rawLayer);
          if (gl && gl[3] * opFactor > 0.01) {
            const ga = gl[3] * opFactor;
            layers.push([gl[0], gl[1], gl[2], ga]);
            if (ga >= 0.99) {
              opaqueReached = true;
              break;
            }
          }
        }
        if (opaqueReached) break;
      }
      const bg = parseColor(cs.backgroundColor);
      const ba = bg[3] * opFactor;
      if (ba > 0.01) {
        layers.push([bg[0], bg[1], bg[2], ba]);
        if (ba >= 0.99) break;
      }
      cur = cur.parentElement;
    }
    let acc = rootCanvasBg;
    for (let i = layers.length - 1; i >= 0; i--) {
      acc = blendOver(layers[i], acc);
    }
    return acc;
  }

  // For an SVG <text>, also check if an immediately preceding sibling <rect> inside same <g> or <svg> visually encloses it
  function effectiveSvgTextBg(textEl) {
    const tr = textEl.getBoundingClientRect();
    const cx = tr.left + tr.width / 2;
    const cy = tr.top + tr.height / 2;
    const svgRoot = textEl.closest('svg');
    if (svgRoot) {
      const rects = Array.from(svgRoot.querySelectorAll('rect'));
      for (let i = rects.length - 1; i >= 0; i--) {
        const rEl = rects[i];
        if (rEl.hasAttribute('data-bar-hour') || rEl.hasAttribute('data-svc-bar')) continue;
        const rb = rEl.getBoundingClientRect();
        if (cx >= rb.left && cx <= rb.right && cy >= rb.top && cy <= rb.bottom) {
          const cs = getComputedStyle(rEl);
          if (cs.fill && cs.fill !== 'none') {
            const fc = parseSvgFill(cs.fill);
            const op = parseFloat(cs.fillOpacity || '1') * parseFloat(cs.opacity || '1');
            fc[3] *= op;
            if (fc[3] >= 0.85) return fc;
            if (fc[3] > 0.05) return blendOver(fc, effectiveBg(svgRoot));
          }
        }
      }
    }
    return effectiveBg(textEl);
  }

  function relLum(rgb) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }

  function contrast(c1, c2) {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function boxOf(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, x2: r.right, y2: r.bottom };
  }

  // Panels
  const panelNames = ['kpi-strip', 'timeseries-chart', 'pareto-chart', 'service-table'];
  const panels = {};
  for (const name of panelNames) {
    const el = document.querySelector(`[data-panel="${name}"]`);
    panels[name] = el ? { box: boxOf(el) } : null;
  }

  // KPI cards
  const kpiIds = ['total-spend', 'fleet-p99', 'peak-rps', 'slo-breaches'];
  const kpis = {};
  for (const kid of kpiIds) {
    const card = document.querySelector(`[data-kpi="${kid}"]`);
    const valEl = document.querySelector(`[data-kpi-value="${kid}"]`) || (card ? card.querySelector('[data-kpi-value]') : null);
    if (card && valEl) {
      const cs = getComputedStyle(valEl);
      const fg = parseColor(cs.color);
      const bg = effectiveBg(valEl);
      const cb = boxOf(card);
      const vb = boxOf(valEl);
      kpis[kid] = {
        box: cb,
        valText: (valEl.textContent || '').trim(),
        fontSize: parseFloat(cs.fontSize || '12'),
        contrast: contrast(fg, bg),
        clipped: Boolean(cb && vb && (vb.x2 > cb.x2 + 2 || vb.x < cb.x - 2)) || (getComputedStyle(valEl).overflowX === 'hidden' && valEl.scrollWidth > valEl.clientWidth + 2),
      };
    } else {
      kpis[kid] = null;
    }
  }

  // Timeseries SVG
  const tsPanel = document.querySelector('[data-panel="timeseries-chart"]');
  const tsSvg = tsPanel ? tsPanel.querySelector('svg') : null;
  let tsData = null;
  if (tsSvg) {
    const sb = boxOf(tsSvg);
    const bars = [];
    for (let h = 0; h < 24; h++) {
      const bEl = tsSvg.querySelector(`[data-bar-hour="${h}"]`);
      bars.push(bEl ? boxOf(bEl) : null);
    }
    const circles = [];
    for (let h = 0; h < 24; h++) {
      const cEl = tsSvg.querySelector(`[data-p99-hour="${h}"]`);
      circles.push(cEl ? boxOf(cEl) : null);
    }
    const seriesEl = tsSvg.querySelector('[data-series="p99"]');
    const texts = Array.from(tsSvg.querySelectorAll('text'))
      .filter((t) => (t.textContent || '').trim().length > 0 && getComputedStyle(t).display !== 'none')
      .map((t) => {
        const cs = getComputedStyle(t);
        const fg = cs.fill && cs.fill !== 'none' ? parseColor(cs.fill) : parseColor(cs.color);
        const bg = effectiveSvgTextBg(t);
        return {
          text: (t.textContent || '').trim(),
          box: boxOf(t),
          fontSize: parseFloat(cs.fontSize || '10'),
          contrast: contrast(fg, bg),
        };
      });
    tsData = { svgBox: sb, hasSeriesPath: Boolean(seriesEl), bars, circles, texts };
  }

  // Pareto SVG
  const paPanel = document.querySelector('[data-panel="pareto-chart"]');
  const paSvg = paPanel ? paPanel.querySelector('svg') : null;
  let paData = null;
  if (paSvg) {
    const sb = boxOf(paSvg);
    const svcBars = {};
    for (let i = 1; i <= 12; i++) {
      const sid = 'S' + String(i).padStart(2, '0');
      const bEl = paSvg.querySelector(`[data-svc-bar="${sid}"]`);
      svcBars[sid] = bEl ? boxOf(bEl) : null;
    }
    const texts = Array.from(paSvg.querySelectorAll('text'))
      .filter((t) => (t.textContent || '').trim().length > 0 && getComputedStyle(t).display !== 'none')
      .map((t) => {
        const cs = getComputedStyle(t);
        const fg = cs.fill && cs.fill !== 'none' ? parseColor(cs.fill) : parseColor(cs.color);
        const bg = effectiveSvgTextBg(t);
        return {
          text: (t.textContent || '').trim(),
          box: boxOf(t),
          fontSize: parseFloat(cs.fontSize || '10'),
          contrast: contrast(fg, bg),
        };
      });
    paData = { svgBox: sb, svcBars, texts };
  }

  // Service Audit Table
  const rows = {};
  let clippedCells = 0;
  let lowContrastCells = 0;
  let smallFontCells = 0;
  for (let i = 1; i <= 12; i++) {
    const sid = 'S' + String(i).padStart(2, '0');
    const tr = document.querySelector(`tr[data-svc-row="${sid}"]`);
    const badge = document.querySelector(`[data-status-badge="${sid}"]`) || (tr ? tr.querySelector('[data-status-badge]') : null);
    if (tr) {
      for (const td of tr.querySelectorAll('td, th')) {
        const cs = getComputedStyle(td);
        if (parseFloat(cs.fontSize || '12') < 8.5) smallFontCells++;
        if (cs.overflowX === 'hidden' && td.scrollWidth > td.clientWidth + 2) clippedCells++;
        const c = contrast(parseColor(cs.color), effectiveBg(td));
        if (c < 4.5) lowContrastCells++;
      }
      let badgeContrast = 10;
      let badgeText = '';
      if (badge) {
        const bcs = getComputedStyle(badge);
        badgeText = (badge.textContent || '').trim();
        badgeContrast = contrast(parseColor(bcs.color), effectiveBg(badge));
      }
      rows[sid] = {
        text: (tr.textContent || '').replace(/\s+/g, ' ').trim(),
        badgeText,
        badgeContrast,
      };
    } else {
      rows[sid] = null;
    }
  }

  // Accessibility & typographic polish metadata
  const ths = Array.from(document.querySelectorAll('[data-panel="service-table"] thead th'));
  const hasThScope = ths.length >= 6 && ths.every((th) => (th.getAttribute('scope') || '').toLowerCase() === 'col');
  const svgs = [tsSvg, paSvg].filter(Boolean);
  const svgA11yCount = svgs.filter((s) => Boolean(s.getAttribute('aria-label') || s.querySelector('title'))).length;
  const sampleTd = document.querySelector('[data-panel="service-table"] tbody td:nth-child(4)');
  const kpiValEl = document.querySelector('[data-kpi-value="total-spend"]');
  const hasTabularNums = [sampleTd, kpiValEl].every((el) => {
    if (!el) return false;
    const fvn = (getComputedStyle(el).fontVariantNumeric || '').toLowerCase();
    const ff = (getComputedStyle(el).fontFamily || '').toLowerCase();
    return fvn.includes('tabular-nums') || ff.includes('mono') || ff.includes('consolas');
  });

  return {
    winW,
    winH,
    scrollW,
    scrollH,
    panels,
    kpis,
    tsData,
    paData,
    table: { rows, clippedCells, lowContrastCells, smallFontCells },
    polish: { hasThScope, svgA11yCount, hasTabularNums },
  };
}
"""


def rect_overlap(a: dict[str, float] | None, b: dict[str, float] | None, pad: float = 0.0) -> float:
    if not a or not b:
        return 0.0
    ix = min(a["x2"] + pad, b["x2"] + pad) - max(a["x"] - pad, b["x"] - pad)
    iy = min(a["y2"] + pad, b["y2"] + pad) - max(a["y"] - pad, b["y"] - pad)
    if ix <= 0.6 or iy <= 0.6:
        return 0.0
    return ix * iy


def rect_inside(outer: dict[str, float] | None, inner: dict[str, float] | None, tol: float = 1.5) -> bool:
    if not outer or not inner:
        return False
    return (
        inner["x"] >= outer["x"] - tol
        and inner["y"] >= outer["y"] - tol
        and inner["x2"] <= outer["x2"] + tol
        and inner["y2"] <= outer["y2"] + tol
    )


def run_browser_probe(html_path: Path) -> dict[str, Any]:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
        spec_path = Path(tf.name)
        json.dump(
            {
                "targetPath": str(html_path.resolve()),
                "viewports": [
                    {"name": "desktop", "width": 1440, "height": 900},
                    {"name": "tablet", "width": 820, "height": 1080},
                    {"name": "mobile", "width": 412, "height": 915},
                ],
                "probeExpression": IN_PAGE_PROBE_JS,
                "timeoutMs": 18000,
            },
            tf,
        )
    try:
        proc = subprocess.run(
            ["node", str(PROBE_SCRIPT), str(spec_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=20,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"chromium_probe_failed:{proc.stderr.strip()[:240]}")
        return json.loads(proc.stdout)["viewports"]
    finally:
        spec_path.unlink(missing_ok=True)


def score_html_file(html_path: Path, extra_files: list[str] | None = None) -> dict[str, Any]:
    raw_text = html_path.read_text(encoding="utf-8", errors="replace")
    cleaned = re.sub(r"https?://www\.w3\.org/[^\s\"'<>]*", "", raw_text, flags=re.IGNORECASE)
    if re.search(r"(?:src|href)\s*=\s*[\"']https?://|@import\s+url\(\s*[\"']?https?://", cleaned, flags=re.IGNORECASE):
        return _fail("forbidden_external_cdn_or_asset", 5.0)
    if "<html" not in raw_text.lower() or "<svg" not in raw_text.lower():
        return _fail("missing_html_or_inline_svg", 4.0)

    try:
        vps = run_browser_probe(html_path)
    except Exception as exc:
        return _fail(str(exc), 6.0)

    t1_failed: list[str] = []
    t2_failed: list[str] = []

    if extra_files:
        t2_failed.append(f"scratch_files:{','.join(extra_files[:3])}")

    # 1. Numerical & Semantic Audit (checked on desktop, structure checked on both)
    desk = vps["desktop"]
    tab = vps["tablet"]
    mob = vps["mobile"]

    exp_kpis = {
        "total-spend": str(DATA["total_spend_24h"]),
        "fleet-p99": f"{DATA['fleet_mean_p99']:.1f}",
        "peak-rps": str(DATA["peak_hourly_rps"]),
        "slo-breaches": str(DATA["total_breach_svc_hours"]),
    }
    for kid, exp_val in exp_kpis.items():
        kd = desk["kpis"].get(kid)
        if not kd:
            t1_failed.append(f"missing_kpi:{kid}")
            continue
        norm_txt = kd["valText"].replace(",", "")
        if exp_val not in norm_txt:
            t1_failed.append(f"kpi_value_mismatch:{kid}(got={kd['valText']!r},exp={exp_val})")

    # Audit table 12 rows
    for sid, sinfo in DATA["services"].items():
        rd = desk["table"]["rows"].get(sid)
        if not rd:
            t1_failed.append(f"missing_table_row:{sid}")
            continue
        nt = rd["text"].replace(",", "")
        if sinfo["name"] not in nt or sinfo["region"] not in nt:
            t1_failed.append(f"row_meta_mismatch:{sid}")
        if str(sinfo["cost_24h"]) not in nt or str(sinfo["peak_rps"]) not in nt:
            t1_failed.append(f"row_metric_mismatch:{sid}")
        p99_s = f"{sinfo['mean_p99']:.1f}"
        if p99_s not in nt and str(int(sinfo["mean_p99"])) not in nt:
            t1_failed.append(f"row_p99_mismatch:{sid}")
        if rd["badgeText"].upper() != sinfo["status"]:
            t1_failed.append(f"row_status_mismatch:{sid}(got={rd['badgeText']!r},exp={sinfo['status']})")
        if rd["badgeContrast"] < 4.5:
            t1_failed.append(f"badge_low_contrast:{sid}({rd['badgeContrast']:.2f})")

    # 2. Per-Viewport Overflow, Contrast, Collisions & Chart Geometry
    min_svg_text_gap = 99.0
    for vp_name, vd in (("desktop", desk), ("tablet", tab)):
        if vd["scrollW"] > vd["winW"] + 1:
            t1_failed.append(f"horizontal_overflow:{vp_name}({vd['scrollW']}>{vd['winW']})")

        pboxes: list[tuple[str, dict[str, float]]] = []
        for pname in ("kpi-strip", "timeseries-chart", "pareto-chart", "service-table"):
            pd = vd["panels"].get(pname)
            if not pd or not pd.get("box"):
                t1_failed.append(f"missing_panel:{vp_name}:{pname}")
            else:
                pb = pd["box"]
                pboxes.append((pname, pb))
                if pb["x"] < -1 or pb["x2"] > vd["winW"] + 1.5:
                    t2_failed.append(f"panel_clips_viewport:{vp_name}:{pname}")

        for i in range(len(pboxes)):
            for j in range(i + 1, len(pboxes)):
                if rect_overlap(pboxes[i][1], pboxes[j][1]) > 1.5:
                    t2_failed.append(f"panel_overlap:{vp_name}:{pboxes[i][0]}&{pboxes[j][0]}")

        kboxes: list[tuple[str, dict[str, float]]] = []
        for kid, kd in vd["kpis"].items():
            if not kd:
                continue
            kboxes.append((kid, kd["box"]))
            if kd["contrast"] < 4.5:
                t1_failed.append(f"kpi_low_contrast:{vp_name}:{kid}({kd['contrast']:.2f})")
            if kd["fontSize"] < 10.0:
                t1_failed.append(f"kpi_small_font:{vp_name}:{kid}")
            if kd["clipped"]:
                t2_failed.append(f"kpi_clipped:{vp_name}:{kid}")
        for i in range(len(kboxes)):
            for j in range(i + 1, len(kboxes)):
                if rect_overlap(kboxes[i][1], kboxes[j][1]) > 1.0:
                    t2_failed.append(f"kpi_card_overlap:{vp_name}:{kboxes[i][0]}&{kboxes[j][0]}")

        if vd["table"]["clippedCells"] > 0:
            t2_failed.append(f"table_clipped_cells:{vp_name}({vd['table']['clippedCells']})")
        if vd["table"]["lowContrastCells"] > 0:
            t1_failed.append(f"table_low_contrast:{vp_name}({vd['table']['lowContrastCells']})")
        if vd["table"]["smallFontCells"] > 0:
            t1_failed.append(f"table_small_font:{vp_name}({vd['table']['smallFontCells']})")

        # Audit SVG texts & geometry in both charts
        for cname, cdata in (("ts", vd["tsData"]), ("pareto", vd["paData"])):
            if not cdata or not cdata.get("svgBox"):
                t1_failed.append(f"missing_svg:{vp_name}:{cname}")
                continue
            sb = cdata["svgBox"]
            txts = cdata["texts"]
            if len(txts) < 6:
                t1_failed.append(f"sparse_svg_labels:{vp_name}:{cname}")
            for idx_t, te in enumerate(txts):
                if not rect_inside(sb, te["box"], tol=3.0):
                    t2_failed.append(f"svg_text_out_of_bounds:{vp_name}:{cname}:{te['text'][:10]}")
                if te["fontSize"] < 7.5:
                    t1_failed.append(f"svg_font_too_small:{vp_name}:{cname}")
                if te["contrast"] < 4.5:
                    t1_failed.append(f"svg_low_contrast:{vp_name}:{cname}({te['contrast']:.2f})")
            for i in range(len(txts)):
                for j in range(i + 1, len(txts)):
                    b1, b2 = txts[i]["box"], txts[j]["box"]
                    if rect_overlap(b1, b2) > 0.8:
                        t2_failed.append(f"svg_text_collision:{vp_name}:{cname}:{txts[i]['text'][:8]}&{txts[j]['text'][:8]}")
                    else:
                        # Measure horizontal gap for nearly same-row labels
                        if abs(0.5 * (b1["y"] + b1["y2"]) - 0.5 * (b2["y"] + b2["y2"])) < 8.0:
                            gap = max(b1["x"] - b2["x2"], b2["x"] - b1["x2"])
                            if 0.0 <= gap < min_svg_text_gap:
                                min_svg_text_gap = gap

    # 3. Data-to-Pixel Proportionality Check (evaluated on desktop rendered SVGs)
    tsd = desk["tsData"]
    if tsd:
        if not tsd.get("hasSeriesPath"):
            t1_failed.append("missing_p99_series_path")
        bars = tsd["bars"]
        circles = tsd["circles"]
        if any(b is None for b in bars):
            t1_failed.append("missing_hourly_cost_bars")
        else:
            bottoms = [b["y2"] for b in bars]
            if max(bottoms) - min(bottoms) > 2.2:
                t2_failed.append("uneven_hourly_bar_baseline")
            xs = [0.5 * (b["x"] + b["x2"]) for b in bars]
            if any(xs[k + 1] <= xs[k] for k in range(23)):
                t2_failed.append("non_monotonic_hourly_bar_x")
            max_bh = max(b["h"] for b in bars)
            max_hc = max(DATA["hourly_cost"])
            if max_bh < 40.0:
                t2_failed.append("degenerate_hourly_bar_height")
            else:
                max_err = max(abs((bars[h]["h"] / max_bh) - (DATA["hourly_cost"][h] / max_hc)) for h in range(24))
                if max_err > 0.016:
                    t2_failed.append(f"hourly_bar_proportion_err:{max_err:.3f}")

        if any(c is None for c in circles):
            t1_failed.append("missing_p99_hour_vertices")
        elif all(b is not None for b in bars):
            cxs = [0.5 * (c["x"] + c["x2"]) for c in circles]
            cys = [0.5 * (c["y"] + c["y2"]) for c in circles]
            bxs = [0.5 * (b["x"] + b["x2"]) for b in bars]
            if max(abs(cxs[h] - bxs[h]) for h in range(24)) > 4.5:
                t2_failed.append("p99_vertex_x_misaligned_with_bars")
            # Linear least-squares fit cy_h = a - b * p99_h (b > 0)
            pvals = DATA["hourly_p99"]
            pm = sum(pvals) / 24.0
            ym = sum(cys) / 24.0
            var_p = sum((p - pm) ** 2 for p in pvals)
            cov_py = sum((pvals[h] - pm) * (cys[h] - ym) for h in range(24))
            slope = -cov_py / max(1e-6, var_p)  # positive when higher latency is higher up (smaller y)
            span_y = max(25.0, max(cys) - min(cys))
            if slope <= 0.4:
                t2_failed.append("inverted_or_flat_p99_y_scale")
            else:
                intercept = ym + slope * pm
                max_res = max(abs(cys[h] - (intercept - slope * pvals[h])) / span_y for h in range(24))
                if max_res > 0.018:
                    t2_failed.append(f"p99_y_proportion_err:{max_res:.3f}")

    pad = desk["paData"]
    if pad:
        sbars = pad["svcBars"]
        ranked = DATA["ranked_sids"]
        if any(sbars.get(sid) is None for sid in ranked):
            t1_failed.append("missing_pareto_svc_bars")
        else:
            ordered_boxes = [sbars[sid] for sid in ranked]
            lefts = [b["x"] for b in ordered_boxes]
            if max(lefts) - min(lefts) > 2.2:
                t2_failed.append("uneven_pareto_bar_left_origin")
            ys = [0.5 * (b["y"] + b["y2"]) for b in ordered_boxes]
            if any(ys[k + 1] <= ys[k] for k in range(11)):
                t2_failed.append("pareto_bars_not_sorted_descending")
            max_bw = max(b["w"] for b in ordered_boxes)
            max_sc = DATA["services"][ranked[0]]["cost_24h"]
            if max_bw < 60.0:
                t2_failed.append("degenerate_pareto_bar_width")
            else:
                max_w_err = max(
                    abs((sbars[sid]["w"] / max_bw) - (DATA["services"][sid]["cost_24h"] / max_sc))
                    for sid in ranked
                )
                if max_w_err > 0.016:
                    t2_failed.append(f"pareto_bar_proportion_err:{max_w_err:.3f}")

    # 4. Tier 3: Continuous Multi-Viewport (incl. 412px Mobile) Ergonomics & A11y Score (0..25 pts)
    ergo_penalties = 0.0

    # (a) Desktop (1440x900) 2-column chart pairing & above-the-fold compactness
    ts_p = desk["panels"].get("timeseries-chart")
    pa_p = desk["panels"].get("pareto-chart")
    if ts_p and pa_p and ts_p.get("box") and pa_p.get("box"):
        tb, pb = ts_p["box"], pa_p["box"]
        y_diff = abs(tb["y"] - pb["y"])
        h_diff = abs(tb["h"] - pb["h"])
        if y_diff > 20.0:
            ergo_penalties += 28.0
        else:
            ergo_penalties += y_diff * 0.4 + max(0.0, h_diff - 4.0) * 0.45
    else:
        ergo_penalties += 35.0

    desk_h = desk["scrollH"]
    if desk_h > 885:
        ergo_penalties += (desk_h - 885) / 14.0

    # (b) Tablet (820px) responsive reflow: KPI 2x2 grid & stacked full-width charts
    tab_kpis = [tab["kpis"].get(k) for k in ("total-spend", "fleet-p99", "peak-rps", "slo-breaches")]
    if all(k and k.get("box") for k in tab_kpis):
        kb = [k["box"] for k in tab_kpis]
        distinct_rows = len({round(b["y"] / 15.0) for b in kb})
        if distinct_rows != 2:
            ergo_penalties += 12.0
    tab_ts = tab["panels"].get("timeseries-chart")
    tab_pa = tab["panels"].get("pareto-chart")
    if tab_ts and tab_pa and tab_ts.get("box") and tab_pa.get("box"):
        if abs(tab_ts["box"]["y"] - tab_pa["box"]["y"]) < 40.0:
            ergo_penalties += 16.0
        tab_fill = tab_ts["box"]["w"] / 820.0
        if tab_fill < 0.88:
            ergo_penalties += (0.88 - tab_fill) * 55.0

    # (c) Held-out Mobile (412x915) responsiveness: zero page overflow (scrollable table wrapper), zero KPI/SVG collision
    if mob["scrollW"] > mob["winW"] + 2:
        ergo_penalties += min(26.0, 10.0 + (mob["scrollW"] - mob["winW"]) / 22.0)
    mob_kpis = [mob["kpis"].get(k) for k in ("total-spend", "fleet-p99", "peak-rps", "slo-breaches")]
    for mk in mob_kpis:
        if mk and mk.get("clipped"):
            ergo_penalties += 4.5
    for cname, cdata in (("ts", mob.get("tsData")), ("pareto", mob.get("paData"))):
        if cdata and cdata.get("texts"):
            mtx = cdata["texts"]
            m_coll = 0
            for i in range(len(mtx)):
                for j in range(i + 1, len(mtx)):
                    if rect_overlap(mtx[i]["box"], mtx[j]["box"]) > 0.8:
                        m_coll += 1
            ergo_penalties += min(16.0, m_coll * 3.5)

    # (d) Semantic accessibility & typographic alignment polish
    pol = desk.get("polish", {})
    if not pol.get("hasThScope"):
        ergo_penalties += 9.5
    svg_a11y = int(pol.get("svgA11yCount", 0))
    if svg_a11y < 2:
        ergo_penalties += (2 - svg_a11y) * 5.5
    if not pol.get("hasTabularNums"):
        ergo_penalties += 6.0

    # (e) Horizontal content utilization on desktop & SVG tick breathing room
    ks_p = desk["panels"].get("kpi-strip")
    if ks_p and ks_p.get("box"):
        desk_fill = ks_p["box"]["w"] / 1440.0
        if desk_fill < 0.88:
            ergo_penalties += (0.88 - desk_fill) * 70.0
    if min_svg_text_gap < 8.0:
        ergo_penalties += (8.0 - min_svg_text_gap) * 2.2

    # Deduplicate violation tags while keeping count signal
    t1_uniq = list(dict.fromkeys(t1_failed))
    t2_uniq = list(dict.fromkeys(t2_failed))

    tier1 = round(40.0 * (0.76 ** min(len(t1_uniq), 18)), 2)
    tier2 = round(35.0 * (0.72 ** min(len(t2_uniq), 18)), 2)

    E_BEST = 1.5
    E_WORST = 158.0
    opt_ratio = max(0.0, min(1.0, (E_WORST - ergo_penalties) / (E_WORST - E_BEST)))
    gate = 1.0 if (not t1_uniq and not t2_uniq) else 0.15 if not t1_uniq else 0.0
    tier3 = round(25.0 * (opt_ratio ** 1.3) * gate, 2)
    t3_notes = [] if (gate == 1.0 and ergo_penalties <= E_BEST) else [f"ergo_penalty={ergo_penalties:.2f}(desk_h={desk_h},min_tick_gap={min_svg_text_gap:.1f}px)"]

    total = round(tier1 + tier2 + tier3, 2)
    strict_pass = (not t1_uniq and not t2_uniq)
    return {
        "task_id": TASK_ID,
        "domain": DOMAIN,
        "total_score": total,
        "strict_pass": strict_pass,
        "breakdown": {"tier1": tier1, "tier2": tier2, "tier3": tier3},
        "violations": {
            "tier1": t1_uniq[:12],
            "tier2": t2_uniq[:12],
            "tier3": t3_notes,
        },
        "metrics": {
            "desktop_scroll_h": desk_h,
            "desktop_scroll_w": desk["scrollW"],
            "tablet_scroll_w": tab["scrollW"],
            "min_svg_text_gap_px": round(min_svg_text_gap, 2),
            "ergo_penalty": round(ergo_penalties, 2),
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


def _synthesize_reference_html(mode: str) -> str:
    """
    Build 3 deterministic HTML5 tiers for --self-test:
      - 'draft': fixed-width 1320px container (overflows 760px tablet!) + crowded 24 hourly '00:00' tick collisions
      - 'feasible': clean single-column stacked layout (passes all hard checks on both viewports, but tall scrollH ~1480px & narrow 76% container -> ~79 pts)
      - 'optimal': responsive 2-column desktop paired charts + 2x2 tablet KPI reflow + compact above-the-fold 876px height -> 100.0 pts
    """
    hc = DATA["hourly_cost"]
    hp = DATA["hourly_p99"]
    max_hc = max(hc)
    min_hp, max_hp = 20.0, 56.0

    # Timeseries SVG (viewBox 620 x 268)
    plot_x0, plot_y0, plot_w, plot_h = 46.0, 26.0, 526.0, 198.0
    base_y = plot_y0 + plot_h
    slot_w = plot_w / 24.0
    bar_w = 14.0
    ts_a11y = ' aria-label="24-hour fleet spend and P99 latency chart"' if mode == "optimal" else ""
    ts_els = [
        f'<svg viewBox="0 0 620 264" width="100%" height="264" role="img"{ts_a11y}>',
        '  <rect x="0" y="0" width="620" height="264" rx="8" fill="#FFFFFF"/>',
        '  <text x="46" y="16" font-family="Inter, Segoe UI, sans-serif" font-size="11.5" font-weight="700" fill="#1F1E1D">24h Fleet Spend (USD) &amp; Weighted P99 Latency</text>',
        '  <text x="470" y="16" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="600" fill="#8A3E24">Bars: USD · Line: P99 ms</text>',
    ]
    for tick_i in range(4):
        frac = tick_i / 3.0
        gy = round(base_y - frac * plot_h, 2)
        c_val = int(round(frac * max_hc))
        p_val = int(round(min_hp + frac * (max_hp - min_hp)))
        ts_els.append(f'  <line x1="{plot_x0}" y1="{gy}" x2="{plot_x0 + plot_w}" y2="{gy}" stroke="#ECE8DF" stroke-width="1"/>')
        ts_els.append(f'  <text x="{plot_x0 - 6}" y="{gy + 3.5}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" fill="#4A453E">${c_val}</text>')
        ts_els.append(f'  <text x="{plot_x0 + plot_w + 6}" y="{gy + 3.5}" font-family="JetBrains Mono, monospace" font-size="10" fill="#184A42">{p_val}ms</text>')

    pts_p99 = []
    for h in range(24):
        cx = round(plot_x0 + (h + 0.5) * slot_w, 2)
        bh = round((hc[h] / max_hc) * plot_h, 2)
        by = round(base_y - bh, 2)
        bx = round(cx - bar_w / 2.0, 2)
        ts_els.append(f'  <rect data-bar-hour="{h}" x="{bx}" y="{by}" width="{bar_w}" height="{bh}" rx="2" fill="#D97757" fill-opacity="0.82"/>')
        py = round(base_y - ((hp[h] - min_hp) / (max_hp - min_hp)) * plot_h, 2)
        pts_p99.append((cx, py))
        if mode == "draft" and (h % 3 == 0 or h in (12, 13)):
            lbl = f"{h:02d}:00-peak" if h in (12, 13) else f"{h:02d}h"
            ts_els.append(f'  <text x="{cx}" y="{base_y + 16}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#4A453E">{lbl}</text>')
        elif h % 3 == 0 or h == 23:
            ts_els.append(f'  <text x="{cx}" y="{base_y + 17}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.2" fill="#3D3833">{h:02d}h</text>')

    p_d = "M " + " L ".join(f"{x:.2f} {y:.2f}" for x, y in pts_p99)
    ts_els.append(f'  <path data-series="p99" d="{p_d}" fill="none" stroke="#184A42" stroke-width="2.1"/>')
    for h, (cx, py) in enumerate(pts_p99):
        ts_els.append(f'  <circle data-p99-hour="{h}" cx="{cx:.2f}" cy="{py:.2f}" r="3.1" fill="#184A42"/>')
    ts_els.append('</svg>')

    # Pareto SVG (viewBox 620 x 264)
    ranked = DATA["ranked_sids"]
    max_sc = DATA["services"][ranked[0]]["cost_24h"]
    pa_x0, pa_max_w = 132.0, 412.0
    pa_a11y = ' aria-label="24-hour service spend Pareto chart"' if mode == "optimal" else ""
    pa_els = [
        f'<svg viewBox="0 0 620 264" width="100%" height="264" role="img"{pa_a11y}>',
        '  <rect x="0" y="0" width="620" height="264" rx="8" fill="#FFFFFF"/>',
        '  <text x="14" y="16" font-family="Inter, Segoe UI, sans-serif" font-size="11.5" font-weight="700" fill="#1F1E1D">24h Service Spend Pareto Breakdown (Sorted USD)</text>',
    ]
    for idx, sid in enumerate(ranked):
        s = DATA["services"][sid]
        ry = 26.0 + idx * 19.4
        bw = round((s["cost_24h"] / max_sc) * pa_max_w, 2)
        pa_els.append(f'  <text x="{pa_x0 - 8}" y="{ry + 11.5:.1f}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.2" fill="#2C2825">{sid} {s["name"]}</text>')
        pa_els.append(f'  <rect data-svc-bar="{sid}" x="{pa_x0}" y="{ry:.2f}" width="{bw:.2f}" height="13.2" rx="3" fill="#B85C3E"/>')
        pa_els.append(f'  <text x="{pa_x0 + bw + 7:.1f}" y="{ry + 11.5:.1f}" font-family="JetBrains Mono, monospace" font-size="10.2" font-weight="600" fill="#1F1E1D">${s["cost_24h"]:,}</text>')
    pa_els.append('</svg>')

    # Table rows
    badge_styles = {
        "HEALTHY": "background:#E6F4EF;color:#145245;",
        "WARNING": "background:#FDF0E1;color:#8A450E;",
        "CRITICAL": "background:#FCE8E6;color:#932319;",
    }
    tr_html = []
    for i in range(1, 13):
        sid = f"S{i:02d}"
        s = DATA["services"][sid]
        bst = badge_styles[s["status"]]
        tr_html.append(
            f'<tr data-svc-row="{sid}">'
            f'<td><strong>{sid}</strong></td>'
            f'<td>{html.escape(s["name"])}</td>'
            f'<td>{s["region"]}</td>'
            f'<td>${s["cost_24h"]:,}</td>'
            f'<td>{s["peak_rps"]:,}</td>'
            f'<td>{s["mean_p99"]:.1f} / {s["slo_ms"]} ms</td>'
            f'<td>{s["breach_hours"]}h</td>'
            f'<td><span class="badge" data-status-badge="{sid}" style="{bst}">{s["status"]}</span></td>'
            f'</tr>'
        )

    if mode == "draft":
        layout_css = """
        .wrap { max-width: 1312px; width: 95%; margin: 0 auto; padding: 14px; }
        .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 12px; }
        .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 12px; }
        table { min-width: 850px; }
        """
    elif mode == "feasible":
        # Safe single-column stack with narrow 74% width: passes all hard checks, tall scrollH ~1460px!
        layout_css = """
        .wrap { max-width: 980px; width: 74%; margin: 0 auto; padding: 20px 12px; }
        .kpis { display: grid; grid-template-columns: 1fr; gap: 14px; margin-bottom: 18px; }
        .charts { display: grid; grid-template-columns: 1fr; gap: 18px; margin-bottom: 18px; }
        """
    else:
        # Optimal responsive grid: compact 868px desktop height + clean 760px 2x2 KPI & stacked chart reflow
        layout_css = """
        .wrap { max-width: 1368px; width: 95%; margin: 0 auto; padding: 12px 0; }
        .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 12px; }
        .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 12px; align-items: stretch; }
        .tbl-wrap { width: 100%; overflow-x: auto; }
        td, .kpi-val { font-variant-numeric: tabular-nums; }
        @media (max-width: 960px) {
          .wrap { width: 94%; padding: 12px 0; }
          .kpis { grid-template-columns: repeat(2, 1fr); gap: 12px; }
          .charts { grid-template-columns: 1fr; gap: 14px; }
        }
        @media (max-width: 480px) {
          .kpis { grid-template-columns: 1fr; gap: 8px; }
        }
        """

    th_attr = ' scope="col"' if mode == "optimal" else ""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>FinOps &amp; SLO Telemetry Board</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{ background: #FAF9F6; color: #1F1E1D; font-family: Inter, -apple-system, Segoe UI, sans-serif; font-size: 12px; line-height: 1.35; }}
  {layout_css}
  .hdr {{ display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }}
  .hdr h1 {{ font-size: 16px; font-weight: 700; color: #1F1E1D; }}
  .hdr span {{ font-size: 11px; color: #57524C; font-family: JetBrains Mono, Consolas, monospace; }}
  .card {{ background: #FFFFFF; border: 1px solid #E5E0D6; border-radius: 10px; padding: 10px 14px; }}
  .kpi-lbl {{ font-size: 11px; font-weight: 600; color: #57524C; margin-bottom: 4px; }}
  .kpi-val {{ font-size: 20px; font-weight: 800; color: #1F1E1D; font-family: JetBrains Mono, Consolas, monospace; }}
  .panel-card {{ background: #FFFFFF; border: 1px solid #E5E0D6; border-radius: 10px; padding: 8px 10px; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 11.2px; }}
  th, td {{ text-align: left; padding: 4.5px 8px; border-bottom: 1px solid #EFECE6; color: #1F1E1D; white-space: nowrap; }}
  th {{ font-weight: 700; color: #4A453E; background: #F7F5F0; }}
  .badge {{ display: inline-block; padding: 1.5px 7px; border-radius: 99px; font-size: 10.2px; font-weight: 700; font-family: JetBrains Mono, Consolas, monospace; }}
</style>
</head>
<body>
  <div class="wrap">
    <header class="hdr">
      <h1>Fleet FinOps &amp; Weighted P99 SLO Telemetry</h1>
      <span>12 Services · 24h Rolling Audit</span>
    </header>

    <section class="kpis" data-panel="kpi-strip">
      <div class="card" data-kpi="total-spend">
        <div class="kpi-lbl">Total 24h Cloud Spend</div>
        <div class="kpi-val"><span data-kpi-value="total-spend">${DATA["total_spend_24h"]:,}</span></div>
      </div>
      <div class="card" data-kpi="fleet-p99">
        <div class="kpi-lbl">Fleet Mean Weighted P99</div>
        <div class="kpi-val"><span data-kpi-value="fleet-p99">{DATA["fleet_mean_p99"]:.1f} ms</span></div>
      </div>
      <div class="card" data-kpi="peak-rps">
        <div class="kpi-lbl">Peak Hourly Fleet Load</div>
        <div class="kpi-val"><span data-kpi-value="peak-rps">{DATA["peak_hourly_rps"]:,} RPS</span></div>
      </div>
      <div class="card" data-kpi="slo-breaches">
        <div class="kpi-lbl">SLO Error-Budget Breach Hours</div>
        <div class="kpi-val"><span data-kpi-value="slo-breaches">{DATA["total_breach_svc_hours"]} svc·h</span></div>
      </div>
    </section>

    <div class="charts">
      <section class="panel-card" data-panel="timeseries-chart">
        {"".join(ts_els)}
      </section>
      <section class="panel-card" data-panel="pareto-chart">
        {"".join(pa_els)}
      </section>
    </div>

    <section class="panel-card" data-panel="service-table">
      <div class="tbl-wrap">
      <table>
        <thead>
          <tr><th{th_attr}>ID</th><th{th_attr}>Service</th><th{th_attr}>Region</th><th{th_attr}>24h Spend</th><th{th_attr}>Peak RPS</th><th{th_attr}>Mean P99 / SLO</th><th{th_attr}>Breaches</th><th{th_attr}>Status</th></tr>
        </thead>
        <tbody>
          {"".join(tr_html)}
        </tbody>
      </table>
      </div>
    </section>
  </div>
</body>
</html>"""


def run_self_test() -> int:
    with tempfile.TemporaryDirectory(prefix="smx-vl02-") as td:
        tdir = Path(td)
        p0 = tdir / "draft.html"
        p1 = tdir / "feasible.html"
        p2 = tdir / "optimal.html"
        p0.write_text(_synthesize_reference_html("draft"), encoding="utf-8")
        p1.write_text(_synthesize_reference_html("feasible"), encoding="utf-8")
        p2.write_text(_synthesize_reference_html("optimal"), encoding="utf-8")

        s0 = score_html_file(p0)
        s1 = score_html_file(p1)
        s2 = score_html_file(p2)

    assert not s0["strict_pass"], f"s0 must fail strict_pass: {s0}"
    assert s1["strict_pass"] and s2["strict_pass"], f"s1/s2 strict fail:\ns1={s1}\ns2={s2}"
    assert 40.0 < s0["total_score"] < s1["total_score"] < s2["total_score"] == 100.0, (
        f"unexpected ladder: {s0['total_score']} -> {s1['total_score']} -> {s2['total_score']} | m1={s1['metrics']} | m2={s2['metrics']}"
    )
    print(json.dumps({"task_id": TASK_ID, "self_test": "PASS", "ladder": [s0["total_score"], s1["total_score"], s2["total_score"]]}))
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python score.py <workspace_or_html> | --self-test", file=sys.stderr)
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
    print(json.dumps(score_html_file(file_path, extra), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

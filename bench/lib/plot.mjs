/**
 * Warm-editorial SVG chart generator for SuperMax Benchmark `summary.json` outputs.
 *
 * Palette:
 *   Canvas:  #FAF9F6   Card:    #FFFFFF   Border: #E8E4DC
 *   Ink:     #1F1E1D   Muted:   #6B6660   Accent: #D97757 (Warm Terracotta)
 *   Teal:    #2E6F65   Slate:   #5C6B73   Amber:  #C88A36
 */

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
const MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', monospace"

/**
 * Render a 2-panel SVG summary figure (`chart.svg`) from an aggregated `summary.json`:
 *   - Left panel: Mode-level External Score (mean ± sd) + Strict Pass Rate badges
 *   - Right panel: Full-Tree I/O Token vs. Quality Pareto curve across modes
 */
export function renderBenchmarkSummarySvg(summary) {
  const modes = Object.values(summary.byMode ?? {})
  const W = 960
  const H = 430

  const modePalette = {
    'off': '#8C857B',
    'off-max': '#6E7F8D',
    'tier-2': '#C88A36',
    'default': '#D97757',
    'echo-6': '#C96442',
    'deep': '#2E6F65',
  }

  const shortLabel = (m) => {
    const map = {
      'off': 'OFF',
      'off-max': 'OFF (Max)',
      'tier-2': 'Tier 2 (2E)',
      'default': 'Tier 4 (4E)',
      'echo-6': 'Echo-6',
      'deep': 'Tier 8 (8E)',
    }
    return map[m.modeId] ?? m.modeId
  }

  // Left panel geometry (x: 42..460, y: 98..356)
  const lp = { x0: 66, x1: 454, y0: 108, y1: 344 }
  const yScore = (v) => lp.y1 - (Math.max(0, Math.min(100, v)) / 100) * (lp.y1 - lp.y0)

  const barsSvg = []
  const n = Math.max(1, modes.length)
  const slotW = (lp.x1 - lp.x0) / n
  const barW = Math.min(46, slotW * 0.54)

  for (let i = 0; i < modes.length; i++) {
    const m = modes[i]
    const cx = lp.x0 + slotW * (i + 0.5)
    const bx = cx - barW / 2
    const by = yScore(m.scoreMean)
    const bh = lp.y1 - by
    const col = modePalette[m.modeId] ?? '#D97757'
    const sdTop = yScore(Math.min(100, m.scoreMean + (m.scoreSd ?? 0)))
    const sdBot = yScore(Math.max(0, m.scoreMean - (m.scoreSd ?? 0)))

    barsSvg.push(
      `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bh).toFixed(1)}" rx="5" fill="${col}" fill-opacity="0.9"/>`,
    )
    if ((m.scoreSd ?? 0) > 0.05) {
      barsSvg.push(
        `<line x1="${cx.toFixed(1)}" y1="${sdTop.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${sdBot.toFixed(1)}" stroke="#1F1E1D" stroke-width="1.5"/>`,
        `<line x1="${(cx - 5).toFixed(1)}" y1="${sdTop.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${sdTop.toFixed(1)}" stroke="#1F1E1D" stroke-width="1.5"/>`,
        `<line x1="${(cx - 5).toFixed(1)}" y1="${sdBot.toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y2="${sdBot.toFixed(1)}" stroke="#1F1E1D" stroke-width="1.5"/>`,
      )
    }
    barsSvg.push(
      `<text x="${cx.toFixed(1)}" y="${(Math.min(by, sdTop) - 8).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="11.5" font-weight="700" fill="#1F1E1D">${m.scoreMean.toFixed(1)}</text>`,
      `<text x="${cx.toFixed(1)}" y="${(lp.y1 + 18).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="#1F1E1D">${esc(shortLabel(m))}</text>`,
      `<text x="${cx.toFixed(1)}" y="${(lp.y1 + 33).toFixed(1)}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="#6B6660">SPR ${(m.strictPassRate * 100).toFixed(0)}%</text>`,
    )
  }

  // Right panel geometry: Token-vs-Quality Pareto (x: 540..916, y: 108..344)
  const rp = { x0: 552, x1: 912, y0: 108, y1: 344 }
  const maxTok = Math.max(10_000, ...modes.map((m) => m.treeNonCachedMean ?? 0)) * 1.12
  const xTok = (t) => rp.x0 + (Math.max(0, t) / maxTok) * (rp.x1 - rp.x0)
  const yPareto = (v) => rp.y1 - (Math.max(0, Math.min(100, v)) / 100) * (rp.y1 - rp.y0)

  const sortedByTok = [...modes].sort((a, b) => a.treeNonCachedMean - b.treeNonCachedMean)
  const polyPts = sortedByTok.map((m) => `${xTok(m.treeNonCachedMean).toFixed(1)},${yPareto(m.scoreMean).toFixed(1)}`).join(' ')

  const nodesSvg = sortedByTok.map((m, idx) => {
    const px = xTok(m.treeNonCachedMean)
    const py = yPareto(m.scoreMean)
    const col = modePalette[m.modeId] ?? '#D97757'
    const dy = idx % 2 === 0 ? -12 : 20
    const anchor = px > rp.x1 - 75 ? 'end' : px < rp.x0 + 45 ? 'start' : 'middle'
    return [
      `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6.5" fill="${col}" stroke="#FFFDF9" stroke-width="2"/>`,
      `<text x="${px.toFixed(1)}" y="${(py + dy).toFixed(1)}" text-anchor="${anchor}" font-family="${FONT}" font-size="10.5" font-weight="600" fill="#1F1E1D">${esc(shortLabel(m))} (${(m.treeNonCachedMean / 1000).toFixed(1)}k)</text>`,
    ].join('')
  })

  const gridLinesLeft = [0, 25, 50, 75, 100].map((g) => {
    const y = yScore(g)
    return `<line x1="${lp.x0}" y1="${y.toFixed(1)}" x2="${lp.x1}" y2="${y.toFixed(1)}" stroke="#ECE8DF" stroke-dasharray="${g === 0 ? 'none' : '3,3'}"/>` +
           `<text x="${lp.x0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="${MONO}" font-size="10" fill="#8A847D">${g}</text>`
  })

  const gridLinesRight = [0, 25, 50, 75, 100].map((g) => {
    const y = yPareto(g)
    return `<line x1="${rp.x0}" y1="${y.toFixed(1)}" x2="${rp.x1}" y2="${y.toFixed(1)}" stroke="#ECE8DF" stroke-dasharray="${g === 0 ? 'none' : '3,3'}"/>` +
           `<text x="${rp.x0 - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="${MONO}" font-size="10" fill="#8A847D">${g}</text>`
  })

  const xTicks = [0, 0.25, 0.5, 0.75, 1.0].map((r) => {
    const tv = Math.round((maxTok * r) / 1000)
    const x = rp.x0 + r * (rp.x1 - rp.x0)
    return `<text x="${x.toFixed(1)}" y="${rp.y1 + 18}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="#8A847D">${tv}k</text>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(summary.benchmarkId)} Benchmark Results">
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>
  <text x="28" y="36" font-family="${FONT}" font-size="16" font-weight="700" fill="#1F1E1D">${esc(summary.benchmarkId)} — Quantitative Progression (${esc(summary.preset)})</text>
  <text x="28" y="56" font-family="${FONT}" font-size="12" fill="#6B6660">External 0-token deterministic oracle score (0–100) and full-tree non-cached I/O token footprint</text>

  <rect x="24" y="72" width="452" height="334" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="40" y="94" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">External Quality Score &amp; Strict Pass Rate</text>
  ${gridLinesLeft.join('\n  ')}
  ${barsSvg.join('\n  ')}

  <rect x="496" y="72" width="440" height="334" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="512" y="94" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">Quality vs. Full-Tree Non-Cached I/O Tokens</text>
  ${gridLinesRight.join('\n  ')}
  ${xTicks.join('\n  ')}
  <text x="${((rp.x0 + rp.x1) / 2).toFixed(1)}" y="${rp.y1 + 36}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="#6B6660">Full-Tree Non-Cached I/O Tokens (Parent + Reviewer Subagents)</text>
  ${sortedByTok.length > 1 ? `<polyline fill="none" stroke="#D97757" stroke-width="2.2" points="${polyPts}"/>` : ''}
  ${nodesSvg.join('\n  ')}
</svg>
`
}

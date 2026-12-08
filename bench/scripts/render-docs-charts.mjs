#!/usr/bin/env node
/**
 * Generate bilingual SVG figures for README.md, README.en.md, and docs/DETAIL*.md under `docs/assets/`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runTaskSelfTest } from '../lib/scorer.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(benchRoot, '..')
const assetsDir = join(repoRoot, 'docs', 'assets')
mkdirSync(assetsDir, { recursive: true })

const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(join(benchRoot, 'manifest.json'), 'utf8'))
const evoManifestPath = join(benchRoot, 'evo-manifest.json')
const evoManifest = existsSync(evoManifestPath) ? JSON.parse(readFileSync(evoManifestPath, 'utf8')) : { tasks: [] }

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
const MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', monospace"

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// ---------------------------------------------------------------------------
// 1. Hero Banner SVG (zh & en) — 960 x 316
// ---------------------------------------------------------------------------
function renderHeroBanner(lang) {
  const zh = lang === 'zh'
  const W = 960
  const H = 316

  const stages = zh
    ? [
        { num: '01', title: '最高思考 + 2/4/8 档位', desc1: '自动提至最高推理档位', desc2: '上方弹出 2/4/8 软轮次偏好', accent: '#6B6660' },
        { num: '02', title: '可执行校验棘轮', desc1: '先定验收项与评分权重', desc2: '每轮单调扩充确定性断言', accent: '#C96442' },
        { num: '03', title: '独立审阅 + 防回退', desc1: '全新上下文同模型审阅', desc2: 'Best-of-Echo 快照防改坏', accent: '#D97757' },
        { num: '04', title: '正则化离线自演化', desc1: '隔离演化集 + 帕累托筛选', desc2: '盲测门控防题库过拟合', accent: '#2E6F65' },
      ]
    : [
        { num: '01', title: 'Max Effort & 2/4/8 Tiers', desc1: 'Selects top reasoning tier', desc2: 'Upward 2/4/8 soft tier pill', accent: '#6B6660' },
        { num: '02', title: 'Verifier Ratchet', desc1: 'Locks upfront rubrics & tests', desc2: 'Expands executable checks', accent: '#C96442' },
        { num: '03', title: 'Review & Snapshot Guard', desc1: 'Clean-context subagent grade', desc2: 'Best-of-Echo rollback safety', accent: '#D97757' },
        { num: '04', title: 'Regularized Harness RSI', desc1: 'Disjoint evo + Pareto search', desc2: 'Held-out blind admission gate', accent: '#2E6F65' },
      ]

  const stageCards = stages.map((st, idx) => {
    const x = 36 + idx * 226
    const y = 182
    const w = 210
    const h = 108
    const arrow =
      idx < 3
        ? `<path d="M ${x + w + 4} ${y + h / 2} L ${x + w + 12} ${y + h / 2}" stroke="#C9C2B8" stroke-width="1.6" stroke-linecap="round"/>` +
          `<path d="M ${x + w + 9} ${y + h / 2 - 3.5} L ${x + w + 13.5} ${y + h / 2} L ${x + w + 9} ${y + h / 2 + 3.5}" fill="none" stroke="#C9C2B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
        : ''
    return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.2"/>
    <rect x="${x + 14}" y="${y + 14}" width="28" height="18" rx="5" fill="${st.accent}" fill-opacity="0.13"/>
    <text x="${x + 28}" y="${y + 26.5}" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="700" fill="${st.accent}">${st.num}</text>
    <text x="${x + 48}" y="${y + 27}" font-family="${FONT}" font-size="11.8" font-weight="700" fill="#1F1E1D">${esc(st.title)}</text>
    <text x="${x + 14}" y="${y + 56}" font-family="${FONT}" font-size="10.8" fill="#6B6660">${esc(st.desc1)}</text>
    <text x="${x + 14}" y="${y + 76}" font-family="${FONT}" font-size="10.8" fill="#6B6660">${esc(st.desc2)}</text>
    ${arrow}`
  })

  const eyebrow = zh ? 'DEEPSEEK HARNESS 插件 · HARNESS RSI' : 'PLUGIN FOR DEEPSEEK HARNESS · HARNESS RSI'
  const subtitle1 = zh
    ? '融合离线正则化演化与在线任务内微递归的多轮审阅交付工作流：'
    : 'Multi-round review & verification plugin combining offline & intra-task Harness RSI:'
  const subtitle2 = zh
    ? '支持 2 / 4 / 8 软迭代档位偏好、确定性校验棘轮、防回退快照与独立子智能体评审。'
    : '2 / 4 / 8 soft iteration tiers, executable verifier ratchet, snapshot rollback & clean-context review.'
  const promptMock = zh
    ? '实现跨夏令时 Cron 调度器并构建回归验证断言...'
    : 'Implement DST-safe Cron matcher with deterministic assertions...'

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="SuperMax Banner">
  <defs>
    <linearGradient id="smxPillGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#8A3114"/>
      <stop offset="32%" stop-color="#C85D39"/>
      <stop offset="68%" stop-color="#F6BE89"/>
      <stop offset="100%" stop-color="#B85232"/>
    </linearGradient>
    <radialGradient id="smxGlow" cx="78%" cy="22%" r="48%">
      <stop offset="0%" stop-color="#D97757" stop-opacity="0.13"/>
      <stop offset="100%" stop-color="#FAF9F6" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="18" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>
  <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="17" fill="url(#smxGlow)"/>

  <!-- Left Identity Block -->
  <rect x="36" y="26" width="${zh ? 252 : 308}" height="22" rx="11" fill="#D97757" fill-opacity="0.12"/>
  <text x="48" y="40.5" font-family="${MONO}" font-size="10" font-weight="700" letter-spacing="0.5" fill="#B85C3E">${esc(eyebrow)}</text>

  <text x="36" y="84" font-family="${FONT}" font-size="32" font-weight="800" letter-spacing="-0.5" fill="#1F1E1D">SuperMax</text>
  <rect x="214" y="63" width="66" height="24" rx="7" fill="#EFECE6" stroke="#E2DDD3"/>
  <text x="247" y="79" text-anchor="middle" font-family="${MONO}" font-size="11" font-weight="600" fill="#57524C">v${esc(pkg.version)}</text>

  <text x="36" y="120" font-family="${FONT}" font-size="11.8" fill="#57524C">${esc(subtitle1)}</text>
  <text x="36" y="142" font-family="${FONT}" font-size="11.8" fill="#57524C">${esc(subtitle2)}</text>

  <!-- Right Composer UI Mockup Card with Upward 2/4/8 Tier Popover -->
  <rect x="504" y="24" width="420" height="132" rx="14" fill="#FFFFFF" stroke="#E4DFD5" stroke-width="1.3"/>
  <text x="522" y="49" font-family="${FONT}" font-size="11.5" fill="#8A847D">${esc(promptMock)}</text>

  <!-- Upward 2 / 4 / 8 Popover Pill -->
  <rect x="522" y="64" width="${zh ? 124 : 138}" height="26" rx="13" fill="#FAF9F6" stroke="#E2DDD3" stroke-width="1.2"/>
  <text x="532" y="80.5" font-family="${FONT}" font-size="9.8" font-weight="600" fill="#8A847D">${esc(zh ? '轮次' : 'Echoes')}</text>
  <text x="${zh ? 569 : 583}" y="80.5" text-anchor="middle" font-family="${MONO}" font-size="10.2" font-weight="700" fill="#6B6660">2</text>
  <rect x="${zh ? 583 : 597}" y="67.5" width="24" height="19" rx="9.5" fill="#D97757"/>
  <text x="${zh ? 595 : 609}" y="80.5" text-anchor="middle" font-family="${MONO}" font-size="10.2" font-weight="700" fill="#FFFDF9">4</text>
  <text x="${zh ? 625 : 639}" y="80.5" text-anchor="middle" font-family="${MONO}" font-size="10.2" font-weight="700" fill="#6B6660">8</text>

  <line x1="522" y1="98" x2="906" y2="98" stroke="#F1EEE8" stroke-width="1"/>

  <rect x="522" y="110" width="96" height="28" rx="14" fill="url(#smxPillGrad)" stroke="#F6E3D4" stroke-width="1.4"/>
  <rect x="523.5" y="111.5" width="93" height="25" rx="12.5" fill="none" stroke="#FFF9F3" stroke-opacity="0.45" stroke-width="2"/>
  <g transform="translate(532, 117)" fill="#FFFDF9">
    <path d="M9.2 1.5 3.6 9h3.7l-.9 5.5L12.4 7H8.6l.6-5.5Z"/>
  </g>
  <text x="551" y="128.5" font-family="${FONT}" font-size="12" font-weight="700" fill="#FFFDF9">SuperMax</text>

  <text x="628" y="128.5" font-family="${MONO}" font-size="11" font-weight="600" fill="#B85C3E">Echo 2 · ~4</text>

  <rect x="810" y="111" width="96" height="26" rx="8" fill="#F5F3EE" stroke="#E5E0D6"/>
  <text x="858" y="127.5" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="600" fill="#4A4641">Flash · Max</text>

  ${stageCards.join('\n')}
</svg>
`
}

// ---------------------------------------------------------------------------
// 2. Architecture Flow SVG (zh & en) — 960 x 456
// ---------------------------------------------------------------------------
function renderArchitectureFlow(lang) {
  const zh = lang === 'zh'
  const W = 960
  const H = 456

  const title = zh ? 'SuperMax 双层 Harness RSI 工作流程与组件协作' : 'SuperMax Dual-Loop Harness RSI & Execution Workflow'
  const sub = zh
    ? '融合在线单任务微递归（确定性校验棘轮 + 最优快照防回退）与发版前离线正则化编排演化'
    : 'Combines online intra-task micro-recursion (verifier ratchet + snapshot rollback) with offline regularized harness evolution'

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
  <defs>
    <marker id="arrMuted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#8C7B6B"/>
    </marker>
    <marker id="arrAccent" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#D97757"/>
    </marker>
    <marker id="arrGreen" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#2E6F65"/>
    </marker>
  </defs>

  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>

  <text x="28" y="34" font-family="${FONT}" font-size="16" font-weight="700" fill="#1F1E1D">${esc(title)}</text>
  <text x="28" y="54" font-family="${FONT}" font-size="11.5" fill="#6B6660">${esc(sub)}</text>

  <!-- Stage 1 -->
  <rect x="24" y="98" width="160" height="140" rx="12" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1.3"/>
  <rect x="36" y="110" width="84" height="18" rx="5" fill="#EFECE6"/>
  <text x="78" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#57524C">STEP 1</text>
  <text x="36" y="147" font-family="${FONT}" font-size="12.2" font-weight="700" fill="#1F1E1D">${esc(zh ? '提档与 2/4/8 偏好' : 'Max & 2/4/8 Tier')}</text>
  <text x="36" y="169" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 自动切换最高推理档位' : '· Force top reasoning effort')}</text>
  <text x="36" y="188" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 上方弹出 2/4/8 软轮次' : '· Upward 2/4/8 soft tier pill')}</text>
  <text x="36" y="207" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 标准事件折叠会话状态' : '· Durable event projection')}</text>

  <line x1="184" y1="168" x2="206" y2="168" stroke="#8C7B6B" stroke-width="1.8" marker-end="url(#arrMuted)"/>

  <!-- Stage 2 -->
  <rect x="210" y="98" width="186" height="140" rx="12" fill="#FFFFFF" stroke="#E5C8B8" stroke-width="1.4"/>
  <rect x="222" y="110" width="84" height="18" rx="5" fill="#FDF3EC"/>
  <text x="264" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#B85C3E">STEP 2</text>
  <text x="222" y="147" font-family="${MONO}" font-size="12.5" font-weight="700" fill="#1F1E1D">supermax_plan</text>
  <text x="222" y="169" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 拆解任务与评分权重' : '· Decompose & weight rubrics')}</text>
  <text x="222" y="188" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 锁定可证伪验收契约' : '· Lock falsifiable test contract')}</text>
  <text x="222" y="207" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '· 声明可执行校验方法' : '· Specify programmatic checks')}</text>

  <line x1="396" y1="168" x2="420" y2="168" stroke="#D97757" stroke-width="1.8" marker-end="url(#arrAccent)"/>

  <!-- Stage 3: Dual-Track Echo Loop (Route B) -->
  <rect x="424" y="74" width="334" height="190" rx="14" fill="#FFFDFB" stroke="#D97757" stroke-width="1.6" stroke-dasharray="6,4"/>
  <rect x="440" y="65" width="${zh ? 256 : 268}" height="18" rx="9" fill="#D97757"/>
  <text x="${zh ? 568 : 574}" y="77.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#FFFDF9">${esc(zh ? 'STEP 3 · 任务内双轨微递归 (~2 / 4 / 8 轮)' : 'STEP 3 · INTRA-TASK MICRO-RECURSION (~2/4/8)')}</text>

  <rect x="440" y="94" width="276" height="62" rx="9" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.2"/>
  <text x="454" y="116" font-family="${FONT}" font-size="11.2" font-weight="700" fill="#1F1E1D">${esc(zh ? '产物迭代 + 单调扩充可执行校验棘轮' : 'Refine Artifact + Expand Verifier Ratchet')}</text>
  <text x="454" y="136" font-family="${FONT}" font-size="9.8" fill="#6B6660">${esc(zh ? '每轮把新发现的边界漏洞追加为确定性回归断言' : 'Appends newly found edge cases into verifier_command')}</text>

  <line x1="578" y1="156" x2="578" y2="176" stroke="#D97757" stroke-width="1.6" marker-end="url(#arrAccent)"/>

  <rect x="440" y="180" width="276" height="68" rx="9" fill="#FDF6F2" stroke="#EBC9B8" stroke-width="1.3"/>
  <text x="454" y="201" font-family="${MONO}" font-size="11.2" font-weight="700" fill="#B85C3E">supermax_submit</text>
  <text x="582" y="201" font-family="${FONT}" font-size="10.2" font-weight="600" fill="#9E472A">${esc(zh ? '硬护栏 + 审阅 + 快照' : 'Verify · Grade · Snapshot')}</text>
  <text x="454" y="220" font-family="${FONT}" font-size="9.6" fill="#6B6660">${esc(zh ? '先跑 verifier_command 硬校验，再派子智能体审阅；' : 'Runs verifier_command first, grades via clean subagent,')}</text>
  <text x="454" y="236" font-family="${FONT}" font-size="9.6" fill="#6B6660">${esc(zh ? '存档历史最高分快照，出现负优化告警回滚' : 'archives Best-of-Echo snapshot & guards regressions')}</text>

  <path d="M 716 214 L 740 214 Q 746 214 746 206 L 746 129 Q 746 121 740 121 L 720 121" fill="none" stroke="#D97757" stroke-width="1.7" marker-end="url(#arrAccent)"/>
  <text x="731" y="171" text-anchor="middle" font-family="${MONO}" font-size="8.5" font-weight="700" fill="#B85C3E">+1</text>

  <line x1="758" y1="214" x2="784" y2="214" stroke="#2E6F65" stroke-width="2" marker-end="url(#arrGreen)"/>

  <!-- Stage 4: Delivery -->
  <rect x="788" y="98" width="148" height="140" rx="12" fill="#EEF5F3" stroke="#9EC5BC" stroke-width="1.5"/>
  <rect x="800" y="110" width="96" height="18" rx="5" fill="#2E6F65"/>
  <text x="848" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#FFFDF9">ACCEPTED</text>
  <text x="800" y="147" font-family="${FONT}" font-size="12" font-weight="700" fill="#184A42">${esc(zh ? '零回退收敛交付' : 'Verified Delivery')}</text>
  <text x="800" y="169" font-family="${FONT}" font-size="9.8" fill="#2E6F65">${esc(zh ? '✓ 可执行校验退出码 0' : '✓ Verifier exit code 0')}</text>
  <text x="800" y="188" font-family="${FONT}" font-size="9.8" fill="#2E6F65">${esc(zh ? '✓ 验收项全过且无回退' : '✓ All tests pass, 0 ERR')}</text>
  <text x="800" y="207" font-family="${FONT}" font-size="9.8" fill="#2E6F65">${esc(zh ? '✓ 达偏好轮数或饱和收敛' : '✓ Target or saturation met')}</text>

  <!-- Connectors to bottom band -->
  <line x1="468" y1="248" x2="468" y2="306" stroke="#B85C3E" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrAccent)"/>
  <text x="458" y="284" text-anchor="end" font-family="${MONO}" font-size="9" font-weight="600" fill="#B85C3E">${esc(zh ? '派生审阅' : 'spawn')}</text>

  <line x1="504" y1="310" x2="504" y2="252" stroke="#2E6F65" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrGreen)"/>
  <text x="514" y="284" font-family="${MONO}" font-size="9" font-weight="600" fill="#2E6F65">${esc(zh ? '评分+盲区' : 'grade+gaps')}</text>

  <line x1="686" y1="310" x2="686" y2="268" stroke="#8C7B6B" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrMuted)"/>
  <text x="696" y="288" font-family="${MONO}" font-size="9" font-weight="600" fill="#57524C">${esc(zh ? '续推与演化' : 'steer & RSI')}</text>

  <!-- Bottom Left Card -->
  <rect x="24" y="310" width="496" height="122" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.3"/>
  <rect x="40" y="324" width="164" height="18" rx="5" fill="#FDF3EC"/>
  <text x="122" y="336.5" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#B85C3E">REVIEWER &amp; VERIFIER AUDIT</text>
  <text x="40" y="362" font-family="${FONT}" font-size="12.2" font-weight="700" fill="#1F1E1D">${esc(zh ? '独立子智能体审阅（产物 + 检验器双审）' : 'Independent Subagent Review (Artifact + Verifier Audit)')}</text>
  <text x="40" y="384" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '· 全新上下文启动同模型最高推理档位，结合宿主真实校验输出进行客观判分' : '· Clean-context max-effort child agent receives ground-truth host verifier logs')}</text>
  <text x="40" y="403" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '· 同时挑出产物缺陷与 verifier_gaps 漏测边界，驱动下一轮检验棘轮单调变严' : '· Flags both deliverable flaws and verifier_gaps to strengthen next-echo assertions')}</text>

  <!-- Bottom Right Card -->
  <rect x="538" y="310" width="398" height="122" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.3"/>
  <rect x="554" y="324" width="172" height="18" rx="5" fill="#EEF5F3"/>
  <text x="640" y="336.5" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#2E6F65">ROUTE A · OFFLINE HARNESS RSI</text>
  <text x="554" y="362" font-family="${FONT}" font-size="12.2" font-weight="700" fill="#1F1E1D">${esc(zh ? '离线正则化编排演化与运行时续推护栏' : 'Offline Regularized RSI & Runtime Continuity')}</text>
  <text x="554" y="384" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '· bench:rsi 在隔离演化题集上诊断 RCE/FAR/ERR 轨迹，经防泄露剪枝与盲测准入' : '· bench:rsi optimizes policy/reviewer prompts on disjoint tasks with anti-leakage pruning')}</text>
  <text x="554" y="403" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '· 线上零额外延迟，原生协同 /goal 模式并跨页面刷新、恢复与分叉持久保存' : '· Zero runtime bloat; coordinates with /goal and survives session resume & fork')}</text>
</svg>
`
}

// ---------------------------------------------------------------------------
// 3. Quantitative Benchmark Suite SVG (zh & en) — 960 x 540
// ---------------------------------------------------------------------------
function renderBenchmarkSuite(lang, taskLadders, evoCount) {
  const zh = lang === 'zh'
  const W = 960
  const lp = { x0: 266, x1: 556, yTop: 140, rowH: 26 }
  const bottomGridY = lp.yTop + (taskLadders.length - 1) * lp.rowH + 18
  const panelH = Math.max(446, bottomGridY - 70 + 54)
  const H = 70 + panelH + 24
  const xVal = (s) => lp.x0 + ((Math.max(40, Math.min(100, s)) - 40) / 60) * (lp.x1 - lp.x0)

  const domainTagColor = {
    rule_opt: { bg: '#FDF3EC', fg: '#B85C3E', zh: '规则优化', en: 'Rule/Opt' },
    constrained_text: { bg: '#EEF5F3', fg: '#2E6F65', zh: '受限写作', en: 'Writing' },
    spec_code: { bg: '#EFF2F6', fg: '#485B73', zh: '代码实现', en: 'Coding' },
    visual_layout: { bg: '#F5EFF8', fg: '#6E4582', zh: '视觉排版', en: 'Visual/UI' },
  }

  const gridTicks = [40, 55, 70, 85, 100].map((v) => {
    const x = xVal(v)
    return (
      `<line x1="${x.toFixed(1)}" y1="${lp.yTop - 16}" x2="${x.toFixed(1)}" y2="${bottomGridY}" stroke="#ECE8DF" stroke-dasharray="${v === 100 ? 'none' : '3,3'}"/>` +
      `<text x="${x.toFixed(1)}" y="${bottomGridY + 16}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="#8A847D">${v}</text>`
    )
  })

  const rowsSvg = taskLadders.map((t, idx) => {
    const y = lp.yTop + idx * lp.rowH
    const [s0, s1, s2] = t.ladder
    const x0 = xVal(s0)
    const x1 = xVal(s1)
    const x2 = xVal(s2)
    const dom = domainTagColor[t.domain]
    return `
    <text x="38" y="${y + 4}" font-family="${MONO}" font-size="10" font-weight="600" fill="#1F1E1D">${esc(t.id)}</text>
    <rect x="190" y="${y - 9}" width="56" height="17" rx="4" fill="${dom.bg}"/>
    <text x="218" y="${y + 3}" text-anchor="middle" font-family="${FONT}" font-size="9" font-weight="600" fill="${dom.fg}">${esc(zh ? dom.zh : dom.en)}</text>

    <line x1="${x0.toFixed(1)}" y1="${y}" x2="${x1.toFixed(1)}" y2="${y}" stroke="#C9C2B8" stroke-width="2.8" stroke-linecap="round"/>
    <line x1="${x1.toFixed(1)}" y1="${y}" x2="${x2.toFixed(1)}" y2="${y}" stroke="#D97757" stroke-width="2.8" stroke-linecap="round"/>

    <circle cx="${x0.toFixed(1)}" cy="${y}" r="4.6" fill="#8C857B" stroke="#FFFFFF" stroke-width="1.5"/>
    <text x="${x0.toFixed(1)}" y="${y - 8}" text-anchor="middle" font-family="${MONO}" font-size="8.8" font-weight="600" fill="#6B6660">${s0.toFixed(1)}</text>

    <circle cx="${x1.toFixed(1)}" cy="${y}" r="4.8" fill="#D97757" stroke="#FFFFFF" stroke-width="1.5"/>
    <text x="${(x1 - x0 < 24 ? x1 + 4 : x1).toFixed(1)}" y="${y + 15}" text-anchor="middle" font-family="${MONO}" font-size="8.8" font-weight="700" fill="#B85C3E">${s1.toFixed(1)}</text>

    <circle cx="${x2.toFixed(1)}" cy="${y}" r="5.2" fill="#2E6F65" stroke="#FFFFFF" stroke-width="1.5"/>`
  })

  const mean0 = (taskLadders.reduce((a, t) => a + t.ladder[0], 0) / taskLadders.length).toFixed(1)
  const mean1 = (taskLadders.reduce((a, t) => a + t.ladder[1], 0) / taskLadders.length).toFixed(1)

  const title = zh
    ? `内置定量评测与隔离演化套件（${taskLadders.length} 道盲测题 + ${evoCount} 道隔离演化题）`
    : `Quantitative Benchmark & Disjoint RSI Suite (${taskLadders.length} Held-Out + ${evoCount} Disjoint Evo Tasks)`
  const sub = zh
    ? '本地 0-Token Python 脚本确定性判分，横向对比未开启、提档对照与 2 / 4 / 8 软迭代档位的质量与全树 Token'
    : '0-token deterministic Python scoring across OFF, Max-Effort ablation, and 2 / 4 / 8 soft iteration tiers'

  const presets = zh
    ? [
        { cmd: 'bench:smoke', spec: '1 题 × 2 模式（off / default）', tag: '快速冒烟', kind: 'base' },
        { cmd: 'bench:canary', spec: '1 题 × 4 模式（off / 2 / 4 / 8 档）', tag: '档位递进', kind: 'base' },
        { cmd: 'bench:quick', spec: '3 领域新题 × 4 模式横向对比', tag: '跨域验收', kind: 'base' },
        { cmd: 'bench:frontier', spec: '4 道非饱和前沿题 × 5 模式（NP-hard + Chromium）', tag: '前沿区分', kind: 'frontier' },
        { cmd: 'bench:full', spec: `全部 ${taskLadders.length} 题 × 5 模式完整盲测矩阵`, tag: '全量盲测', kind: 'full' },
        { cmd: 'bench:rsi', spec: '3 道隔离演化题 × RRSI + GEPA 寻优', tag: '离线演化', kind: 'rsi' },
      ]
    : [
        { cmd: 'bench:smoke', spec: '1 task × 2 modes (off / default)', tag: 'Sanity', kind: 'base' },
        { cmd: 'bench:canary', spec: '1 task × 4 modes (off / 2 / 4 / 8)', tag: 'Tier Curve', kind: 'base' },
        { cmd: 'bench:quick', spec: '3 domains × 4 modes balanced check', tag: 'Cross-Domain', kind: 'base' },
        { cmd: 'bench:frontier', spec: '4 non-saturating tasks × 5 modes (NP-hard + CDP)', tag: 'Frontier', kind: 'frontier' },
        { cmd: 'bench:full', spec: `All ${taskLadders.length} held-out tasks × 5 modes`, tag: 'Full Suite', kind: 'full' },
        { cmd: 'bench:rsi', spec: '3 disjoint evo tasks × RRSI + GEPA', tag: 'Route A RSI', kind: 'rsi' },
      ]

  const presetRows = presets.map((p, i) => {
    const py = 246 + i * 47
    const isRsi = p.kind === 'rsi'
    const isFrontier = p.kind === 'frontier'
    const isFull = p.kind === 'full'
    const fill = isRsi ? '#EEF5F3' : isFrontier ? '#FDF3EC' : isFull ? '#FDF6F2' : '#FAF9F6'
    const stroke = isRsi ? '#B6D5CE' : isFrontier ? '#E8BEA8' : isFull ? '#F0D5C8' : '#ECE8DF'
    const cmdFg = isRsi ? '#184A42' : isFrontier || isFull ? '#B85C3E' : '#1F1E1D'
    const tagFg = isRsi ? '#2E6F65' : '#B85C3E'
    return `
    <rect x="614" y="${py}" width="304" height="40" rx="7" fill="${fill}" stroke="${stroke}"/>
    <text x="624" y="${py + 16}" font-family="${MONO}" font-size="10.2" font-weight="700" fill="${cmdFg}">${esc(p.cmd)}</text>
    <text x="908" y="${py + 16}" text-anchor="end" font-family="${FONT}" font-size="9.6" font-weight="700" fill="${tagFg}">${esc(p.tag)}</text>
    <text x="624" y="${py + 32}" font-family="${FONT}" font-size="9.4" fill="#6B6660">${esc(p.spec)}</text>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>

  <text x="28" y="34" font-family="${FONT}" font-size="16" font-weight="700" fill="#1F1E1D">${esc(title)}</text>
  <text x="28" y="54" font-family="${FONT}" font-size="11.5" fill="#6B6660">${esc(sub)}</text>

  <rect x="24" y="70" width="560" height="${panelH}" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="38" y="94" font-family="${FONT}" font-size="13" font-weight="700" fill="#1F1E1D">${esc(zh ? `${taskLadders.length} 道盲测题三层分值标尺（0–100 分）` : `${taskLadders.length}-Task Held-Out 3-Tier Scoring Scale (0–100)`)}</text>

  <circle cx="44" cy="114" r="4.5" fill="#8C857B"/>
  <text x="53" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? `单轮初稿 (${mean0})` : `Draft (${mean0})`)}</text>
  <circle cx="206" cy="114" r="4.5" fill="#D97757"/>
  <text x="215" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? `可行解 (${mean1})` : `Feasible (${mean1})`)}</text>
  <circle cx="364" cy="114" r="4.5" fill="#2E6F65"/>
  <text x="373" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '最优解 (100.0)' : 'Optimal (100.0)')}</text>

  ${gridTicks.join('\n  ')}
  ${rowsSvg.join('\n')}

  <text x="304" y="${bottomGridY + 38}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '总分构成：基础规则 (40) + 耦合约束与自审计对账 (35) + 全局最优/连续美学 (25)' : 'Score = Base Rules (40) + Coupled & Geometric Guards (35) + Continuous Optimality (25)')}</text>

  <rect x="600" y="70" width="336" height="${panelH}" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="614" y="94" font-family="${FONT}" font-size="13" font-weight="700" fill="#1F1E1D">${esc(zh ? '五组对照模式与演化套件' : '5 Control Modes & RSI Suite')}</text>
  <text x="614" y="113" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '完整追踪 Score · η · ERR · RCE · FAR 诊断指标' : 'Tracks Score · η · ERR · RCE · FAR diagnostics')}</text>

  <rect x="614" y="126" width="304" height="84" rx="8" fill="#FAF9F6" stroke="#ECE8DF"/>
  <text x="626" y="146" font-family="${MONO}" font-size="9.8" font-weight="700" fill="#4A4641">off · off-max · tier-2 · default(4) · deep(8)</text>
  <text x="626" y="166" font-family="${FONT}" font-size="9.6" fill="#6B6660">${esc(zh ? '对齐输入框 2 / 4 / 8 软迭代档位偏好，' : 'Aligned with composer 2 / 4 / 8 soft tiers;')}</text>
  <text x="626" y="183" font-family="${FONT}" font-size="9.6" fill="#6B6660">${esc(zh ? `外循环演化集 (evo-tasks) 与 ${taskLadders.length} 道盲测题严格隔离` : `evo-tasks strictly disjoint from ${taskLadders.length} held-out tasks`)}</text>
  <text x="626" y="200" font-family="${FONT}" font-size="9.6" fill="#2E6F65">${esc(zh ? '防止题库特征泄露（ModularRSI + RRSI 准则）' : 'preventing benchmark overfitting (ModularRSI + RRSI)')}</text>

  <text x="614" y="234" font-family="${FONT}" font-size="12" font-weight="700" fill="#1F1E1D">${esc(zh ? '评测与离线演化命令预设' : 'Benchmark & RSI Presets')}</text>
  ${presetRows.join('\n')}
</svg>
`
}

// ---------------------------------------------------------------------------
// 4. Empirical Verification & Regularized RSI Results SVG (zh & en) — 960 x 504
// ---------------------------------------------------------------------------
function renderEmpiricalResults(lang) {
  const zh = lang === 'zh'
  const W = 960
  const H = 504

  const title = zh
    ? '沙箱全量实测：前沿套件质量递进、软档位 Token 缩放与离线防膨胀门控'
    : 'Sandbox Empirical Verification: Frontier Quality Gains, Token Scaling & Anti-Bloat RSI'
  const sub = zh
    ? '基于 89 个真实多智能体会话树（20 前沿区分会话 + 60 封闭基线会话 + 9 隔离演化会话，累计 1,554 万非缓存 I/O Token）'
    : 'Measured across 89 live multi-agent session trees (20 frontier + 60 regression baseline + 9 disjoint RSI; 15.54M non-cached I/O tokens)'

  const frontierModes = [
    { label: 'OFF', score: 91.97, sd: '11.2', tok: '119.6K', mult: '1.00×', col: '#8C857B' },
    { label: 'OFF (Max)', score: 97.25, sd: '1.6', tok: '158.0K', mult: '1.32×', col: '#6E7F8D' },
    { label: zh ? '2 档 (~2E)' : 'Tier 2 (~2E)', score: 97.17, sd: '3.6', tok: '218.4K', mult: '1.83×', col: '#C88A36' },
    { label: zh ? '4 档 (~4E)' : 'Tier 4 (~4E)', score: 97.52, sd: '2.7', tok: '311.9K', mult: '2.61×', col: '#D97757' },
    { label: zh ? '8 档 (~8E)' : 'Tier 8 (~8E)', score: 98.35, sd: '2.0', tok: '457.7K', mult: '3.83×', col: '#2E6F65' },
  ]

  const barX0 = 122
  const barMaxW = 154
  const frontierRows = frontierModes.map((m, idx) => {
    const y = 132 + idx * 38
    const bw = Math.max(12, ((m.score - 85) / 15) * barMaxW)
    return `
    <text x="38" y="${y + 15}" font-family="${FONT}" font-size="10.4" font-weight="600" fill="#1F1E1D">${esc(m.label)}</text>
    <rect x="${barX0}" y="${y + 2}" width="${barMaxW}" height="18" rx="5" fill="#F2EFE9"/>
    <rect x="${barX0}" y="${y + 2}" width="${bw.toFixed(1)}" height="18" rx="5" fill="${m.col}" fill-opacity="0.92"/>
    <text x="284" y="${y + 15}" font-family="${MONO}" font-size="9.5" font-weight="700" fill="#1F1E1D">${m.score.toFixed(2)}±${m.sd}</text>
    <text x="470" y="${y + 15}" text-anchor="end" font-family="${MONO}" font-size="9.3" fill="#57524C">${m.tok} (${m.mult})</text>`
  })

  const taskHighlights = zh
    ? [
        {
          id: 'ro-05-vrptw-fleet',
          tag: '120 客户电车路径',
          line: 'OFF 76.30 (漏发车松弛致等待 4854m) → 2 档 100.0 (J=36,689) · 8 档 [86.5→96.2→97.4]',
          bg: '#FDF6F2',
          border: '#F0D5C8',
          fg: '#B85C3E',
        },
        {
          id: 'ro-06-dag-mempeak',
          tag: '160 算子显存排程',
          line: '4 档审阅驱动单会话跃升 [79.05 → 100.0] (+20.95 分) · 8 档 [87.32 → 100.0] (J=34,538 最优)',
          bg: '#FDF6F2',
          border: '#F0D5C8',
          fg: '#B85C3E',
        },
        {
          id: 'vl-01-topology-svg',
          tag: 'Chromium 拓扑图',
          line: '全模式 100% 通过 DOM 几何无重叠与对比度硬校验 · 8 档能量 56.22 (0 穿透 / 5 交叉)',
          bg: '#F5EFF8',
          border: '#DFCFEA',
          fg: '#6E4582',
        },
        {
          id: 'vl-02-telemetry-board',
          tag: '三视口响应式看板',
          line: '人体工学罚分连续收敛 43.98 → 20.64：OFF 91.56 → OFF-Max 95.40 → 8 档 95.97 → 4 档 96.10',
          bg: '#EEF5F3',
          border: '#B6D5CE',
          fg: '#184A42',
        },
      ]
    : [
        {
          id: 'ro-05-vrptw-fleet',
          tag: '120-Cust EV VRPTW',
          line: 'OFF 76.30 (4854m wait blind spot) → Tier-2 100.0 (J=36,689) · Deep [86.5→96.2→97.4]',
          bg: '#FDF6F2',
          border: '#F0D5C8',
          fg: '#B85C3E',
        },
        {
          id: 'ro-06-dag-mempeak',
          tag: '160-Op HBM DAG',
          line: 'Default Echo recovery [79.05 → 100.0] (+20.95 pts) · Deep [87.32 → 100.0] (best J=34,538)',
          bg: '#FDF6F2',
          border: '#F0D5C8',
          fg: '#B85C3E',
        },
        {
          id: 'vl-01-topology-svg',
          tag: 'Chromium Mesh SVG',
          line: '100% live Blink bbox & WCAG pass · Deep layout energy 56.22 <= 110 (0 pill piercings)',
          bg: '#F5EFF8',
          border: '#DFCFEA',
          fg: '#6E4582',
        },
        {
          id: 'vl-02-telemetry-board',
          tag: '3-Viewport FinOps UI',
          line: 'Ergonomic penalty cut 43.98 → 20.64: OFF 91.56 → OFF-Max 95.40 → Deep 95.97 → Default 96.10',
          bg: '#EEF5F3',
          border: '#B6D5CE',
          fg: '#184A42',
        },
      ]

  const highlightCards = taskHighlights.map((t, i) => {
    const ry = 126 + i * 53
    return `
    <rect x="512" y="${ry}" width="410" height="46" rx="8" fill="${t.bg}" stroke="${t.border}" stroke-width="1.1"/>
    <text x="522" y="${ry + 17}" font-family="${MONO}" font-size="9.8" font-weight="700" fill="#1F1E1D">${esc(t.id)}</text>
    <text x="912" y="${ry + 17}" text-anchor="end" font-family="${FONT}" font-size="9.3" font-weight="700" fill="${t.fg}">${esc(t.tag)}</text>
    <text x="522" y="${ry + 35}" font-family="${FONT}" font-size="9.1" fill="#4A4641">${esc(t.line)}</text>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>

  <text x="28" y="34" font-family="${FONT}" font-size="15.5" font-weight="700" fill="#1F1E1D">${esc(title)}</text>
  <text x="28" y="54" font-family="${FONT}" font-size="11" fill="#6B6660">${esc(sub)}</text>

  <!-- Top-Left Card: 4x5 Frontier Non-Saturating Suite -->
  <rect x="24" y="70" width="460" height="278" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="38" y="94" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '前沿非饱和套件 4×5 实测：外部得分与全树 Token' : '4×5 Frontier Suite: External Score & Full-Tree Tokens')}</text>
  <text x="38" y="112" font-family="${FONT}" font-size="9.8" fill="#2E6F65">${esc(zh ? '20 会话 100% 严格通过 · FAR = 0.0% · ERR = 0.0% · RCE: 11.18 → 6.04 → 5.81' : '100% Strict Pass (20 runs) · FAR = 0.0% · ERR = 0.0% · RCE: 11.18 → 6.04 → 5.81')}</text>
  ${frontierRows.join('\n')}
  <text x="38" y="334" font-family="${FONT}" font-size="9.3" fill="#6B6660">${esc(zh ? '归因拆解：Max 推理贡献 +5.28 分 (1.32×)；多轮独立审阅推升至 98.35 并压缩标准差 5.6×。' : 'Attribution: Max effort adds +5.28 pts (1.32×); multi-echo review lifts to 98.35 & cuts SD 5.6×.')}</text>

  <!-- Top-Right Card: Frontier Task Trajectories -->
  <rect x="498" y="70" width="438" height="278" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="512" y="94" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '分题真实轨迹：NP-Hard 连续寻优与 Chromium 视觉几何' : 'Per-Task Live Trajectories: NP-Hard & Chromium Geometry')}</text>
  <text x="512" y="112" font-family="${FONT}" font-size="9.8" fill="#6B6660">${esc(zh ? '消除封闭小规模自证天花板，暴露单轮盲区与多轮审阅回升轨迹' : 'Breaks closed-form ceiling, exposing single-turn blind spots & multi-echo recoveries')}</text>
  ${highlightCards.join('\n')}

  <!-- Bottom Card: 12x5 Regression Baseline + 9 Disjoint RSI Runs -->
  <rect x="24" y="362" width="912" height="120" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>

  <rect x="38" y="374" width="436" height="96" rx="8" fill="#FAF9F6" stroke="#ECE8DF"/>
  <text x="50" y="394" font-family="${FONT}" font-size="11.4" font-weight="700" fill="#1F1E1D">${esc(zh ? '12×5 封闭自证回归基线（60 会话 · 安全与档位缩放）' : '12×5 Closed-Form Safety Baseline (60 Sessions · Scaling)')}</text>
  <text x="50" y="415" font-family="${MONO}" font-size="9.5" font-weight="700" fill="#2E6F65">${esc(zh ? '全模式 100.00 ± 0.00 (SPR 100%) · FAR = 0.0% · ERR = 0.0%' : 'All Modes 100.00 ± 0.00 (SPR 100%) · FAR = 0.0% · ERR = 0.0%')}</text>
  <text x="50" y="435" font-family="${MONO}" font-size="9.2" fill="#4A4641">OFF 54.0K (1.00×) · T2 152.5K (2.82×) · T4 216.2K (4.00×) · T8 327.1K (6.06×)</text>
  <text x="50" y="455" font-family="${FONT}" font-size="9.2" fill="#6B6660">${esc(zh ? '确定性饱和门控在连续两轮零缺陷校验后自动收敛，避免 8 档无益空转。' : 'Verified deterministic saturation converges early once two verified rounds pass cleanly.')}</text>

  <rect x="488" y="374" width="434" height="96" rx="8" fill="#EEF5F3" stroke="#B6D5CE"/>
  <text x="500" y="394" font-family="${FONT}" font-size="11.4" font-weight="700" fill="#184A42">${esc(zh ? '离线正则化演化门控（9 隔离会话 · RRSI + GEPA 防膨胀）' : 'Offline Regularized RSI Gate (9 Disjoint Runs · Anti-Bloat)')}</text>
  <text x="500" y="415" font-family="${MONO}" font-size="9.4" font-weight="700" fill="#184A42">${esc(zh ? 'gen0-baseline (0 字 · 主会话 30.4K · RCE 0.00) 帕累托晋级 ✓' : 'gen0-baseline (0 chars · Parent 30.4K · RCE 0.00) Pareto ✓')}</text>
  <text x="500" y="435" font-family="${FONT}" font-size="9.2" fill="#57524C">${esc(zh ? '拦截 +647/+650 字膨胀突变（同为 100 分但主会话 Token 暴涨 +84%~+99%）' : 'Pruned +647/+650-char mutations (+84%–99% parent token bloat at equal score)')}</text>
  <text x="500" y="455" font-family="${FONT}" font-size="9.2" fill="#9E472A">${esc(zh ? '轨迹诊断修复审阅摘要截断后，ct-04 审阅 Token 占比由 67.0% 降至 30.2%–40.6%。' : 'Trajectory fix (8K Reviewer prompt context) cut ct-04 reviewer share 67% → 30%–41%.')}</text>
</svg>
`
}

function main() {
  const taskLadders = manifest.tasks.map((t) => {
    const res = runTaskSelfTest(join(benchRoot, t.dir, 'score.py'))
    return { id: t.id, domain: t.domain, ladder: res.ladder }
  })

  const outputs = [
    ['hero-banner.svg', renderHeroBanner('zh')],
    ['hero-banner.en.svg', renderHeroBanner('en')],
    ['architecture-flow.svg', renderArchitectureFlow('zh')],
    ['architecture-flow.en.svg', renderArchitectureFlow('en')],
    ['benchmark-suite.svg', renderBenchmarkSuite('zh', taskLadders, (evoManifest.tasks ?? []).length)],
    ['benchmark-suite.en.svg', renderBenchmarkSuite('en', taskLadders, (evoManifest.tasks ?? []).length)],
    ['benchmark-results.svg', renderEmpiricalResults('zh')],
    ['benchmark-results.en.svg', renderEmpiricalResults('en')],
  ]

  for (const [name, svg] of outputs) {
    writeFileSync(join(assetsDir, name), svg, 'utf8')
    console.log(`Generated docs/assets/${name} (${Buffer.byteLength(svg)} bytes)`)
  }
}

main()

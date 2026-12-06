#!/usr/bin/env node
/**
 * Generate SVG figures for README.md and README.en.md under `docs/assets/`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runTaskSelfTest } from '../lib/scorer.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(benchRoot, '..')
const assetsDir = join(repoRoot, 'docs', 'assets')
mkdirSync(assetsDir, { recursive: true })

const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(join(benchRoot, 'manifest.json'), 'utf8'))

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
// 1. Hero Banner SVG (zh & en) — 960 x 304
// ---------------------------------------------------------------------------
function renderHeroBanner(lang) {
  const zh = lang === 'zh'
  const W = 960
  const H = 304

  const stages = zh
    ? [
        { num: '01', title: '最高思考深度', desc1: '自动开启模型最高推理档', desc2: '关闭开关后恢复原档位', accent: '#6B6660' },
        { num: '02', title: '先定验收标准', desc1: '拆解子任务与评分维度', desc2: '全程固定验收条件', accent: '#C96442' },
        { num: '03', title: '独立子智能体审阅', desc1: '全新上下文逐轮检查产物', desc2: '返回具体问题与修改项', accent: '#D97757' },
        { num: '04', title: '达标后交付', desc1: '默认完成至少 4 轮审阅', desc2: '全部验收项通过后输出', accent: '#2E6F65' },
      ]
    : [
        { num: '01', title: 'Top Reasoning', desc1: 'Selects highest effort tier', desc2: 'Restores prior tier on OFF', accent: '#6B6660' },
        { num: '02', title: 'Upfront Criteria', desc1: 'Defines steps & rubrics', desc2: 'Keeps criteria fixed all run', accent: '#C96442' },
        { num: '03', title: 'Independent Review', desc1: 'Fresh-context subagent check', desc2: 'Returns concrete fix items', accent: '#D97757' },
        { num: '04', title: 'Verified Delivery', desc1: 'Runs at least 4 review rounds', desc2: 'Delivers once all checks pass', accent: '#2E6F65' },
      ]

  const stageCards = stages.map((st, idx) => {
    const x = 36 + idx * 226
    const y = 172
    const w = 210
    const h = 106
    const arrow =
      idx < 3
        ? `<path d="M ${x + w + 4} ${y + h / 2} L ${x + w + 12} ${y + h / 2}" stroke="#C9C2B8" stroke-width="1.6" stroke-linecap="round"/>` +
          `<path d="M ${x + w + 9} ${y + h / 2 - 3.5} L ${x + w + 13.5} ${y + h / 2} L ${x + w + 9} ${y + h / 2 + 3.5}" fill="none" stroke="#C9C2B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
        : ''
    return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.2"/>
    <rect x="${x + 14}" y="${y + 14}" width="28" height="18" rx="5" fill="${st.accent}" fill-opacity="0.13"/>
    <text x="${x + 28}" y="${y + 26.5}" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="700" fill="${st.accent}">${st.num}</text>
    <text x="${x + 48}" y="${y + 27}" font-family="${FONT}" font-size="12" font-weight="700" fill="#1F1E1D">${esc(st.title)}</text>
    <text x="${x + 14}" y="${y + 56}" font-family="${FONT}" font-size="11" fill="#6B6660">${esc(st.desc1)}</text>
    <text x="${x + 14}" y="${y + 76}" font-family="${FONT}" font-size="11" fill="#6B6660">${esc(st.desc2)}</text>
    ${arrow}`
  })

  const eyebrow = zh ? 'DEEPSEEK HARNESS 插件' : 'PLUGIN FOR DEEPSEEK HARNESS'
  const subtitle1 = zh
    ? '面向复杂编码、分析与写作任务的多轮审阅交付工作流：'
    : 'Multi-round review and refinement workflow for complex tasks:'
  const subtitle2 = zh
    ? '先制定清晰验收标准，再经独立子智能体多轮检查修正，达标后输出。'
    : 'Plans acceptance criteria upfront and iterates with an independent reviewer.'
  const promptMock = zh
    ? '重构鉴权中间件并补齐边界条件单元测试...'
    : 'Refactor auth middleware and add edge-case tests...'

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
  <rect x="36" y="26" width="${zh ? 168 : 228}" height="22" rx="11" fill="#D97757" fill-opacity="0.12"/>
  <text x="48" y="40.5" font-family="${MONO}" font-size="10" font-weight="700" letter-spacing="0.5" fill="#B85C3E">${esc(eyebrow)}</text>

  <text x="36" y="82" font-family="${FONT}" font-size="32" font-weight="800" letter-spacing="-0.5" fill="#1F1E1D">SuperMax</text>
  <rect x="214" y="61" width="66" height="24" rx="7" fill="#EFECE6" stroke="#E2DDD3"/>
  <text x="247" y="77" text-anchor="middle" font-family="${MONO}" font-size="11" font-weight="600" fill="#57524C">v${esc(pkg.version)}</text>

  <text x="36" y="116" font-family="${FONT}" font-size="12" fill="#57524C">${esc(subtitle1)}</text>
  <text x="36" y="138" font-family="${FONT}" font-size="12" fill="#57524C">${esc(subtitle2)}</text>

  <!-- Right Composer UI Mockup Card -->
  <rect x="504" y="28" width="420" height="114" rx="14" fill="#FFFFFF" stroke="#E4DFD5" stroke-width="1.3"/>
  <text x="522" y="56" font-family="${FONT}" font-size="12" fill="#8A847D">${esc(promptMock)}</text>
  <line x1="522" y1="75" x2="906" y2="75" stroke="#F1EEE8" stroke-width="1"/>

  <rect x="522" y="90" width="96" height="28" rx="14" fill="url(#smxPillGrad)" stroke="#F6E3D4" stroke-width="1.4"/>
  <rect x="523.5" y="91.5" width="93" height="25" rx="12.5" fill="none" stroke="#FFF9F3" stroke-opacity="0.45" stroke-width="2"/>
  <g transform="translate(532, 97)" fill="#FFFDF9">
    <path d="M9.2 1.5 3.6 9h3.7l-.9 5.5L12.4 7H8.6l.6-5.5Z"/>
  </g>
  <text x="551" y="108.5" font-family="${FONT}" font-size="12" font-weight="700" fill="#FFFDF9">SuperMax</text>

  <text x="628" y="108.5" font-family="${MONO}" font-size="11" font-weight="600" fill="#B85C3E">Echo 2</text>

  <rect x="816" y="91" width="90" height="26" rx="8" fill="#F5F3EE" stroke="#E5E0D6"/>
  <text x="861" y="107.5" text-anchor="middle" font-family="${MONO}" font-size="10" font-weight="600" fill="#4A4641">Flash · Max</text>

  ${stageCards.join('\n')}
</svg>
`
}

// ---------------------------------------------------------------------------
// 2. Architecture Flow SVG (zh & en) — 960 x 446
// ---------------------------------------------------------------------------
function renderArchitectureFlow(lang) {
  const zh = lang === 'zh'
  const W = 960
  const H = 446

  const title = zh ? 'SuperMax 工作流程与组件协作' : 'SuperMax Execution & Review Workflow'
  const sub = zh
    ? '同一回合内完成规划、多轮执行修正与独立子智能体审阅，达标后统一输出'
    : 'Completes planning, multi-round refinement, and independent subagent review within a single turn'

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
  <rect x="24" y="98" width="160" height="134" rx="12" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1.3"/>
  <rect x="36" y="110" width="84" height="18" rx="5" fill="#EFECE6"/>
  <text x="78" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#57524C">STEP 1</text>
  <text x="36" y="147" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '开启与提档' : 'Start & Max Tier')}</text>
  <text x="36" y="169" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 自动选择最高推理档位' : '· Select top reasoning tier')}</text>
  <text x="36" y="188" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 载入多轮审阅工作流' : '· Load review workflow')}</text>
  <text x="36" y="207" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 同步会话开关状态' : '· Sync session toggle state')}</text>

  <line x1="184" y1="165" x2="206" y2="165" stroke="#8C7B6B" stroke-width="1.8" marker-end="url(#arrMuted)"/>

  <!-- Stage 2 -->
  <rect x="210" y="98" width="186" height="134" rx="12" fill="#FFFFFF" stroke="#E5C8B8" stroke-width="1.4"/>
  <rect x="222" y="110" width="84" height="18" rx="5" fill="#FDF3EC"/>
  <text x="264" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#B85C3E">STEP 2</text>
  <text x="222" y="147" font-family="${MONO}" font-size="12.5" font-weight="700" fill="#1F1E1D">supermax_plan</text>
  <text x="222" y="169" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 拆解任务执行步骤' : '· Break down task steps')}</text>
  <text x="222" y="188" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 设定各维度评分权重' : '· Define scoring dimensions')}</text>
  <text x="222" y="207" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '· 明确具体验收测试项' : '· List acceptance checks')}</text>

  <line x1="396" y1="165" x2="420" y2="165" stroke="#D97757" stroke-width="1.8" marker-end="url(#arrAccent)"/>

  <!-- Stage 3: Echo Loop -->
  <rect x="424" y="74" width="334" height="184" rx="14" fill="#FFFDFB" stroke="#D97757" stroke-width="1.6" stroke-dasharray="6,4"/>
  <rect x="440" y="65" width="${zh ? 212 : 228}" height="18" rx="9" fill="#D97757"/>
  <text x="${zh ? 546 : 554}" y="77.5" text-anchor="middle" font-family="${MONO}" font-size="9.5" font-weight="700" fill="#FFFDF9">${esc(zh ? 'STEP 3 · ECHO 迭代 (默认 ≥ 4 轮)' : 'STEP 3 · ECHO LOOP (default ≥ 4)')}</text>

  <rect x="440" y="94" width="276" height="60" rx="9" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.2"/>
  <text x="454" y="116" font-family="${FONT}" font-size="11.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '方案实现 → 运行验证 → 结果自查' : 'Implement → Verify → Self-Check')}</text>
  <text x="454" y="136" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '首轮完成可用初稿，后续轮次按审阅意见逐项改进' : 'Build working draft in Echo 1; refine per review fixes')}</text>

  <line x1="578" y1="154" x2="578" y2="174" stroke="#D97757" stroke-width="1.6" marker-end="url(#arrAccent)"/>

  <rect x="440" y="178" width="276" height="64" rx="9" fill="#FDF6F2" stroke="#EBC9B8" stroke-width="1.3"/>
  <text x="454" y="200" font-family="${MONO}" font-size="11.5" font-weight="700" fill="#B85C3E">supermax_submit</text>
  <text x="588" y="200" font-family="${FONT}" font-size="10.8" font-weight="600" fill="#9E472A">${esc(zh ? '提交审阅' : 'Submit Review')}</text>
  <text x="454" y="220" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '未满轮数或仍有未通过项 → 带修改清单进入下一轮' : 'Below min echoes or pending fixes → run next Echo')}</text>

  <path d="M 716 210 L 740 210 Q 746 210 746 202 L 746 129 Q 746 121 740 121 L 720 121" fill="none" stroke="#D97757" stroke-width="1.7" marker-end="url(#arrAccent)"/>
  <text x="731" y="169" text-anchor="middle" font-family="${MONO}" font-size="8.5" font-weight="700" fill="#B85C3E">+1</text>

  <line x1="758" y1="210" x2="784" y2="210" stroke="#2E6F65" stroke-width="2" marker-end="url(#arrGreen)"/>

  <!-- Stage 4: Delivery -->
  <rect x="788" y="98" width="148" height="134" rx="12" fill="#EEF5F3" stroke="#9EC5BC" stroke-width="1.5"/>
  <rect x="800" y="110" width="96" height="18" rx="5" fill="#2E6F65"/>
  <text x="848" y="122.5" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#FFFDF9">ACCEPTED</text>
  <text x="800" y="147" font-family="${FONT}" font-size="12.2" font-weight="700" fill="#184A42">${esc(zh ? '达标输出交付' : 'Final Output')}</text>
  <text x="800" y="169" font-family="${FONT}" font-size="10" fill="#2E6F65">${esc(zh ? '✓ 达到最低审阅轮数' : '✓ Min echoes reached')}</text>
  <text x="800" y="188" font-family="${FONT}" font-size="10" fill="#2E6F65">${esc(zh ? '✓ 验收项全部通过' : '✓ All checks passed')}</text>
  <text x="800" y="207" font-family="${FONT}" font-size="10" fill="#2E6F65">${esc(zh ? '✓ 综合得分 ≥ 阈值' : '✓ Score ≥ passScore')}</text>

  <!-- Connectors to bottom band -->
  <line x1="468" y1="242" x2="468" y2="298" stroke="#B85C3E" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrAccent)"/>
  <text x="458" y="279" text-anchor="end" font-family="${MONO}" font-size="9" font-weight="600" fill="#B85C3E">${esc(zh ? '启动审阅' : 'spawn')}</text>

  <line x1="504" y1="302" x2="504" y2="246" stroke="#2E6F65" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrGreen)"/>
  <text x="514" y="279" font-family="${MONO}" font-size="9" font-weight="600" fill="#2E6F65">${esc(zh ? '评分结果' : 'grade')}</text>

  <line x1="686" y1="302" x2="686" y2="262" stroke="#8C7B6B" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#arrMuted)"/>
  <text x="696" y="284" font-family="${MONO}" font-size="9" font-weight="600" fill="#57524C">${esc(zh ? '防中断续推' : 'continue')}</text>

  <!-- Bottom Left Card -->
  <rect x="24" y="302" width="504" height="120" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.3"/>
  <rect x="40" y="316" width="136" height="18" rx="5" fill="#FDF3EC"/>
  <text x="108" y="328.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#B85C3E">REVIEWER SUBAGENT</text>
  <text x="40" y="354" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '独立评审子智能体' : 'Independent Reviewer Subagent')}</text>
  <text x="40" y="376" font-family="${FONT}" font-size="10.2" fill="#57524C">${esc(zh ? '· 在全新上下文中启动同模型最高推理档位，避免主会话自评盲区' : '· Runs the same model at max effort in a clean context for objective grading')}</text>
  <text x="40" y="395" font-family="${FONT}" font-size="10.2" fill="#57524C">${esc(zh ? '· 直接读取工作区代码、数据与图表进行只读核查，返回分项评分与修改建议' : '· Inspects workspace files read-only, returning scores and required fixes')}</text>

  <!-- Bottom Right Card -->
  <rect x="548" y="302" width="388" height="120" rx="12" fill="#FFFFFF" stroke="#E8E4DC" stroke-width="1.3"/>
  <rect x="564" y="316" width="136" height="18" rx="5" fill="#EFECE6"/>
  <text x="632" y="328.5" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#57524C">RUNTIME GUARDS</text>
  <text x="564" y="354" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#1F1E1D">${esc(zh ? '回合续推与 /goal 协同' : 'Turn Continuity & /goal Coordination')}</text>
  <text x="564" y="376" font-family="${FONT}" font-size="10.2" fill="#57524C">${esc(zh ? '· 未达标前拦截提前结束，需用户决策时通过提问工具交互' : '· Blocks early stops; routes user choices via question tool')}</text>
  <text x="564" y="395" font-family="${FONT}" font-size="10.2" fill="#57524C">${esc(zh ? '· 与 /goal 模式平滑配合，会话刷新与恢复后状态自动保持' : '· Coordinates with /goal and persists state across reloads')}</text>
</svg>
`
}

// ---------------------------------------------------------------------------
// 3. Quantitative Benchmark Suite SVG (zh & en) — 960 x 446
// ---------------------------------------------------------------------------
function renderBenchmarkSuite(lang, taskLadders) {
  const zh = lang === 'zh'
  const W = 960
  const H = 446

  const lp = { x0: 258, x1: 556, yTop: 148, rowH: 40 }
  const xVal = (s) => lp.x0 + ((Math.max(40, Math.min(100, s)) - 40) / 60) * (lp.x1 - lp.x0)

  const domainTagColor = {
    rule_opt: { bg: '#FDF3EC', fg: '#B85C3E', zh: '规则优化', en: 'Rule/Opt' },
    constrained_text: { bg: '#EEF5F3', fg: '#2E6F65', zh: '受限写作', en: 'Writing' },
    spec_code: { bg: '#EFF2F6', fg: '#485B73', zh: '代码实现', en: 'Coding' },
  }

  const gridTicks = [40, 55, 70, 85, 100].map((v) => {
    const x = xVal(v)
    return (
      `<line x1="${x.toFixed(1)}" y1="${lp.yTop - 16}" x2="${x.toFixed(1)}" y2="${lp.yTop + 5 * lp.rowH + 18}" stroke="#ECE8DF" stroke-dasharray="${v === 100 ? 'none' : '3,3'}"/>` +
      `<text x="${x.toFixed(1)}" y="${lp.yTop + 5 * lp.rowH + 34}" text-anchor="middle" font-family="${MONO}" font-size="10" fill="#8A847D">${v}</text>`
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
    <text x="38" y="${y + 4}" font-family="${MONO}" font-size="10.2" font-weight="600" fill="#1F1E1D">${esc(t.id)}</text>
    <rect x="182" y="${y - 9}" width="56" height="17" rx="4" fill="${dom.bg}"/>
    <text x="210" y="${y + 3}" text-anchor="middle" font-family="${FONT}" font-size="9" font-weight="600" fill="${dom.fg}">${esc(zh ? dom.zh : dom.en)}</text>

    <line x1="${x0.toFixed(1)}" y1="${y}" x2="${x1.toFixed(1)}" y2="${y}" stroke="#C9C2B8" stroke-width="3" stroke-linecap="round"/>
    <line x1="${x1.toFixed(1)}" y1="${y}" x2="${x2.toFixed(1)}" y2="${y}" stroke="#D97757" stroke-width="3" stroke-linecap="round"/>

    <circle cx="${x0.toFixed(1)}" cy="${y}" r="5" fill="#8C857B" stroke="#FFFFFF" stroke-width="1.6"/>
    <text x="${x0.toFixed(1)}" y="${y - 9}" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="600" fill="#6B6660">${s0.toFixed(1)}</text>

    <circle cx="${x1.toFixed(1)}" cy="${y}" r="5.2" fill="#D97757" stroke="#FFFFFF" stroke-width="1.6"/>
    <text x="${(x1 - x0 < 24 ? x1 + 4 : x1).toFixed(1)}" y="${y + 16}" text-anchor="middle" font-family="${MONO}" font-size="9.2" font-weight="700" fill="#B85C3E">${s1.toFixed(1)}</text>

    <circle cx="${x2.toFixed(1)}" cy="${y}" r="5.5" fill="#2E6F65" stroke="#FFFFFF" stroke-width="1.6"/>`
  })

  const mean0 = (taskLadders.reduce((a, t) => a + t.ladder[0], 0) / taskLadders.length).toFixed(1)
  const mean1 = (taskLadders.reduce((a, t) => a + t.ladder[1], 0) / taskLadders.length).toFixed(1)

  const title = zh
    ? '内置定量评测套件（6 道任务 · 本地脚本自动判分）'
    : 'Built-In Quantitative Benchmark Suite (6 Tasks · Deterministic Scoring)'
  const sub = zh
    ? '支持在同一模型下横向对比「未开启 / 默认 4 轮 / 深度 6 轮」的完成质量与 Token 消耗'
    : 'Compares completion quality and token usage across OFF, Default (4 echoes), and Deep (6 echoes)'

  const presets = zh
    ? [
        { cmd: 'bench:smoke', spec: '1 题 × 2 模式（off / default）', tag: '快速冒烟' },
        { cmd: 'bench:canary', spec: '1 题 × 3 模式（off / default / deep）', tag: '三档对比' },
        { cmd: 'bench:quick', spec: '3 类各 1 题 × 3 模式', tag: '日常调优' },
        { cmd: 'bench:full', spec: '全部 6 题 × 5 模式 × 3 次重复', tag: '完整评测' },
      ]
    : [
        { cmd: 'bench:smoke', spec: '1 task × 2 modes (off / default)', tag: 'Sanity' },
        { cmd: 'bench:canary', spec: '1 task × 3 modes (off / default / deep)', tag: '3-Tier' },
        { cmd: 'bench:quick', spec: '3 domains × 3 modes balanced suite', tag: 'Tuning' },
        { cmd: 'bench:full', spec: 'All 6 tasks × 5 modes × 3 repeats', tag: 'Full Suite' },
      ]

  const presetRows = presets.map((p, i) => {
    const py = 236 + i * 44
    return `
    <rect x="614" y="${py}" width="304" height="38" rx="7" fill="${i === 1 ? '#FDF6F2' : '#FAF9F6'}" stroke="${i === 1 ? '#F0D5C8' : '#ECE8DF'}"/>
    <text x="624" y="${py + 15}" font-family="${MONO}" font-size="10.2" font-weight="700" fill="${i === 1 ? '#B85C3E' : '#1F1E1D'}">${esc(p.cmd)}</text>
    <text x="908" y="${py + 15}" text-anchor="end" font-family="${FONT}" font-size="9.8" font-weight="700" fill="#2E6F65">${esc(p.tag)}</text>
    <text x="624" y="${py + 31}" font-family="${FONT}" font-size="9.8" fill="#6B6660">${esc(p.spec)}</text>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="#FAF9F6" stroke="#E8E4DC" stroke-width="1.5"/>

  <text x="28" y="34" font-family="${FONT}" font-size="16" font-weight="700" fill="#1F1E1D">${esc(title)}</text>
  <text x="28" y="54" font-family="${FONT}" font-size="11.5" fill="#6B6660">${esc(sub)}</text>

  <rect x="24" y="70" width="560" height="354" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="38" y="94" font-family="${FONT}" font-size="13" font-weight="700" fill="#1F1E1D">${esc(zh ? '6 道测试题三层分值标尺（0–100 分）' : '6-Task 3-Tier Scoring Scale (0–100)')}</text>

  <circle cx="44" cy="114" r="4.5" fill="#8C857B"/>
  <text x="53" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? `单轮初稿 (${mean0})` : `Draft (${mean0})`)}</text>
  <circle cx="206" cy="114" r="4.5" fill="#D97757"/>
  <text x="215" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? `可行解 (${mean1})` : `Feasible (${mean1})`)}</text>
  <circle cx="364" cy="114" r="4.5" fill="#2E6F65"/>
  <text x="373" y="117.5" font-family="${FONT}" font-size="10" fill="#57524C">${esc(zh ? '最优解 (100.0)' : 'Optimal (100.0)')}</text>

  ${gridTicks.join('\n  ')}
  ${rowsSvg.join('\n')}

  <text x="304" y="410" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#6B6660">${esc(zh ? '总分构成：基础规则 (40) + 进阶约束与对账 (35) + 全局最优/边界覆盖 (25)' : 'Score = Base Rules (40) + Coupled Constraints (35) + Optimality & Edge Cases (25)')}</text>

  <rect x="600" y="70" width="336" height="354" rx="12" fill="#FFFFFF" stroke="#E8E4DC"/>
  <text x="614" y="94" font-family="${FONT}" font-size="13" font-weight="700" fill="#1F1E1D">${esc(zh ? '五组对照模式与预设档位' : '5 Control Modes & Run Presets')}</text>
  <text x="614" y="113" font-family="${FONT}" font-size="10.2" fill="#6B6660">${esc(zh ? '统一统计主会话与评审子会话总 Token 消耗' : 'Tracks full-tree parent + reviewer token usage')}</text>

  <rect x="614" y="126" width="304" height="72" rx="8" fill="#FAF9F6" stroke="#ECE8DF"/>
  <text x="626" y="146" font-family="${MONO}" font-size="10" font-weight="600" fill="#4A4641">off · off-max · default · echo-6 · deep</text>
  <text x="626" y="166" font-family="${FONT}" font-size="9.8" fill="#6B6660">${esc(zh ? '覆盖未开启、仅拉高推理档位、默认 4 轮' : 'Covers baseline OFF, max-effort only, 4-echo')}</text>
  <text x="626" y="184" font-family="${FONT}" font-size="9.8" fill="#6B6660">${esc(zh ? '与 6 轮深度迭代，自动生成报告与对比图' : 'default, and 6-echo deep mode with SVG plots')}</text>

  <text x="614" y="222" font-family="${FONT}" font-size="12" font-weight="700" fill="#1F1E1D">${esc(zh ? '按需运行评测档位' : 'Evaluation Presets')}</text>
  ${presetRows.join('\n')}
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
    ['benchmark-suite.svg', renderBenchmarkSuite('zh', taskLadders)],
    ['benchmark-suite.en.svg', renderBenchmarkSuite('en', taskLadders)],
  ]

  for (const [name, svg] of outputs) {
    writeFileSync(join(assetsDir, name), svg, 'utf8')
    console.log(`Generated docs/assets/${name} (${Buffer.byteLength(svg)} bytes)`)
  }
}

main()

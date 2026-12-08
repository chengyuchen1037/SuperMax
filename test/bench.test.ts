import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { apply as applyObserver } from '../bench/observer/index.js'
import { collectFullTreeMetrics } from '../bench/lib/tree-metrics.mjs'
import { probeDocumentInChromium } from '../bench/lib/chromium-dom-probe.mjs'
import { computeOrchestrationDiagnostics, evaluateRunDeliverables, runTaskSelfTest } from '../bench/lib/scorer.mjs'
import { aggregateBenchmarkRuns, renderMarkdownReport } from '../bench/lib/report.mjs'
import { renderBenchmarkSummarySvg } from '../bench/lib/plot.mjs'
import {
  computeAnnealedEditBudget,
  computeParetoFrontier,
  screenCandidateRegularization,
  selectWinningCandidate,
} from '../bench/lib/rsi.mjs'

const BENCH_ROOT = resolve(import.meta.dirname, '..', 'bench')
const MANIFEST = JSON.parse(readFileSync(join(BENCH_ROOT, 'manifest.json'), 'utf8'))
const EVO_MANIFEST = JSON.parse(readFileSync(join(BENCH_ROOT, 'evo-manifest.json'), 'utf8'))

test('all 16 held-out benchmark scorers and 3 disjoint evolution scorers pass --self-test ladder check', () => {
  assert.equal(MANIFEST.tasks.length, 16)
  assert.equal(EVO_MANIFEST.tasks.length, 3)
  const heldIds = new Set(MANIFEST.tasks.map((t: { id: string }) => t.id))

  for (const task of MANIFEST.tasks) {
    const scriptPath = join(BENCH_ROOT, task.dir, 'score.py')
    const res = runTaskSelfTest(scriptPath)
    assert.equal(res.self_test, 'PASS', `${task.id} self-test failed`)
    assert.equal(res.ladder.length, 3)
    const [s0, s1, s2] = res.ladder
    assert.ok(s0! < s1! && s1! < s2! && s2 === 100, `${task.id} non-monotonic ladder: ${res.ladder.join(' -> ')}`)
  }

  for (const evoTask of EVO_MANIFEST.tasks) {
    assert.equal(heldIds.has(evoTask.id), false, `disjointness violated for ${evoTask.id}`)
    const scriptPath = join(BENCH_ROOT, evoTask.dir, 'score.py')
    const res = runTaskSelfTest(scriptPath)
    assert.equal(res.self_test, 'PASS', `${evoTask.id} self-test failed`)
    const [s0, s1, s2] = res.ladder
    assert.ok(s0! < s1! && s1! < s2! && s2 === 100)
  }
})

test('bench-observer snapshots deliverables per Echo outside workspace and supports effort override', async () => {
  const root = mkdtempSync(join(tmpdir(), 'smx-obs-'))
  const wsDir = join(root, 'workspace')
  const metaDir = join(root, 'meta')
  mkdirSync(wsDir, { recursive: true })
  mkdirSync(metaDir, { recursive: true })

  const prevOut = process.env.SMX_BENCH_OUT_DIR
  const prevWs = process.env.SMX_BENCH_WORKSPACE
  const prevFiles = process.env.SMX_BENCH_EXPECTED_FILES
  process.env.SMX_BENCH_OUT_DIR = metaDir
  process.env.SMX_BENCH_WORKSPACE = wsDir
  process.env.SMX_BENCH_EXPECTED_FILES = 'release_plan.json'

  try {
    const listeners = new Map<string, Array<(...a: any[]) => any>>()
    let guardFn: ((exec: any) => unknown) | null = null

    const mockCtx = {
      logger: { info() {}, warn() {} },
      on(ev: string, fn: (...a: any[]) => any) {
        const arr = listeners.get(ev) ?? []
        arr.push(fn)
        listeners.set(ev, arr)
        return () => {}
      },
      tools: {
        guard(fn: (exec: any) => unknown) {
          guardFn = fn
          return () => {}
        },
        register() {},
      },
      llm: {
        async resolveModelInfo() {
          return { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
        },
      },
    }

    applyObserver(mockCtx, { enabled: true, forceMaxEffort: true })
    assert.ok(guardFn, 'observer should register tools.guard')

    // 1) Verify top-level effort override (and subagent exemption)
    let selectedEffort = 'high'
    const topAgent = {
      session: { id: 'sess-parent', header: { id: 'sess-parent' } },
      model: {
        current: () => ({ provider: 'deepseek', model: 'deepseek-flash', reasoningEffort: selectedEffort }),
        select: (sel: { reasoningEffort: string }) => {
          selectedEffort = sel.reasoningEffort
        },
      },
    }
    for (const fn of listeners.get('agent/created') ?? []) await fn({ agent: topAgent })
    assert.equal(selectedEffort, 'max')

    // 2) Verify Echo 1 & Echo 2 workspace snapshotting and path-traversal rejection
    writeFileSync(join(wsDir, 'release_plan.json'), JSON.stringify({ draft: 1 }))
    const guardRes = (guardFn as (e: any) => unknown)({
      name: 'supermax_submit',
      agent: topAgent,
      arguments: { artifact_paths: ['../secret.txt', 'release_plan.json'] },
    })
    assert.equal(guardRes, undefined, 'observer guard must never block execution')

    for (const fn of listeners.get('session/event') ?? []) {
      fn({ id: 'sess-rev-1', header: { origin: 'subagent' } }, { type: 'step/start', data: {} })
      fn(topAgent.session, {
        type: 'tool/result',
        data: {
          meta: {
            supermax: {
              kind: 'submit',
              echo: 1,
              requiredEchoes: 4,
              weightedScore: 7.4,
              accepted: false,
              grade: { verdict: 'revise', passed_test_ids: ['T1'], failed_test_ids: ['T2'], defects_found: ['d1'], required_fixes: ['f1'] },
            },
          },
        },
      })
    }

    // Mutate deliverable in Echo 2 and verify Echo 1 snapshot remained immutable
    writeFileSync(join(wsDir, 'release_plan.json'), JSON.stringify({ draft: 2 }))
    ;(guardFn as (e: any) => unknown)({
      name: 'supermax_submit',
      agent: topAgent,
      arguments: { artifact_paths: ['release_plan.json'] },
    })
    for (const fn of listeners.get('session/event') ?? []) {
      fn(topAgent.session, {
        type: 'tool/result',
        data: {
          meta: {
            supermax: {
              kind: 'submit',
              echo: 2,
              requiredEchoes: 4,
              weightedScore: 9.1,
              accepted: true,
              grade: { verdict: 'accept', passed_test_ids: ['T1', 'T2'], failed_test_ids: [], defects_found: [], required_fixes: [] },
            },
          },
        },
      })
    }

    const snap1 = JSON.parse(readFileSync(join(metaDir, 'snapshots', 'echo-01', 'release_plan.json'), 'utf8'))
    const snap2 = JSON.parse(readFileSync(join(metaDir, 'snapshots', 'echo-02', 'release_plan.json'), 'utf8'))
    assert.deepEqual(snap1, { draft: 1 })
    assert.deepEqual(snap2, { draft: 2 })
  } finally {
    if (prevOut === undefined) delete process.env.SMX_BENCH_OUT_DIR
    else process.env.SMX_BENCH_OUT_DIR = prevOut
    if (prevWs === undefined) delete process.env.SMX_BENCH_WORKSPACE
    else process.env.SMX_BENCH_WORKSPACE = prevWs
    if (prevFiles === undefined) delete process.env.SMX_BENCH_EXPECTED_FILES
    else process.env.SMX_BENCH_EXPECTED_FILES = prevFiles
    rmSync(root, { recursive: true, force: true })
  }
})

test('collectFullTreeMetrics sums parent NDJSON + zstd child subagent sessions accurately', () => {
  const root = mkdtempSync(join(tmpdir(), 'smx-tree-'))
  try {
    const dshHome = join(root, 'dsh-home')
    const wsBucket = join(dshHome, 'sessions', 'ws-hash-1')
    mkdirSync(join(wsBucket, 'sid-parent'), { recursive: true })
    mkdirSync(join(wsBucket, 'sid-rev-1'), { recursive: true })

    const parentEvents = [
      JSON.stringify({ type: 'turn/start', data: {} }),
      JSON.stringify({ type: 'request/header', data: { header: { config: { model: 'deepseek-flash', reasoningEffort: 'max' } } } }),
      JSON.stringify({ type: 'user/message', data: { source: { kind: 'supermax' } } }),
    ].join('\n')
    writeFileSync(join(wsBucket, 'sid-parent', 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(parentEvents)))

    const childEvents = [
      JSON.stringify({ type: 'session/header', data: { origin: 'subagent', parentSessionId: 'sid-parent' } }),
      JSON.stringify({ type: 'step/start', data: {} }),
      JSON.stringify({ type: 'step/end', data: { usage: { inputTokens: 1500, outputTokens: 500, cacheReadTokens: 2000, totalTokens: 4000 } } }),
    ].join('\n')
    writeFileSync(join(wsBucket, 'sid-rev-1', 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(childEvents)))

    const headlessPath = join(root, 'headless.jsonl')
    writeFileSync(
      headlessPath,
      [
        JSON.stringify({ type: 'session', sessionId: 'sid-parent' }),
        JSON.stringify({ type: 'status', phase: 'step_end', usage: { inputTokens: 4000, outputTokens: 2000, cacheReadTokens: 6000, totalTokens: 12000 } }),
        JSON.stringify({ type: 'final', reason: 'completed', text: 'Done.' }),
      ].join('\n'),
    )

    const observerPath = join(root, 'observer.jsonl')
    writeFileSync(observerPath, JSON.stringify({ kind: 'session_seen', sessionId: 'sid-rev-1', origin: 'subagent' }) + '\n')

    const m = collectFullTreeMetrics({
      headlessJsonlPath: headlessPath,
      observerJsonlPath: observerPath,
      dshHome,
      runStartedAtMs: Date.now() - 10_000,
      runFinishedAtMs: Date.now() + 10_000,
    })

    assert.equal(m.sessionId, 'sid-parent')
    assert.equal(m.reviewerCount, 1)
    assert.equal(m.parentUsage.nonCachedIoTokens, 6000)
    assert.equal(m.reviewerUsage.nonCachedIoTokens, 2000)
    assert.equal(m.treeUsage.nonCachedIoTokens, 8000)
    assert.equal(m.reviewerTokenShare, 0.25)
    assert.deepEqual(m.effortsUsed, ['max'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('computeOrchestrationDiagnostics & aggregateBenchmarkRuns compute ERR, RCE, FAR, and summary report', () => {
  const diag = computeOrchestrationDiagnostics(
    { total_score: 100, strict_pass: true },
    [
      { echo: 1, reviewerScore10: 7.0, accepted: false, externalScore: 60, externalStrictPass: false },
      { echo: 2, reviewerScore10: 8.5, accepted: false, externalScore: 90, externalStrictPass: true },
      { echo: 3, reviewerScore10: 8.0, accepted: false, externalScore: 82, externalStrictPass: false }, // regression!
      { echo: 4, reviewerScore10: 9.6, accepted: true, externalScore: 100, externalStrictPass: true },
    ],
  )
  assert.equal(diag.totalEchoes, 4)
  assert.equal(diag.regressions, 1)
  assert.equal(diag.echoRegressionRate, 0.3333)
  assert.equal(diag.falseAccept, false)
  assert.ok(diag.reviewerCalibrationError !== null && diag.reviewerCalibrationError < 8)

  // Verify end-to-end deliverable scoring + report generation on synthetic runs
  const root = mkdtempSync(join(tmpdir(), 'smx-rep-'))
  try {
    const ws = join(root, 'ws')
    mkdirSync(ws, { recursive: true })
    const evalMissing = evaluateRunDeliverables({
      scoreScriptPath: join(BENCH_ROOT, 'tasks', 'ro-01-canary-sched', 'score.py'),
      workspaceDir: ws,
    })
    assert.equal(evalMissing.finalGrade.total_score, 0)
    assert.equal(evalMissing.finalGrade.strict_pass, false)

    const summary = aggregateBenchmarkRuns({
      manifest: MANIFEST,
      presetName: 'canary',
      runs: [
        {
          taskId: 'ro-01-canary-sched',
          modeId: 'off',
          metrics: { parentUsage: { nonCachedIoTokens: 8000 }, treeUsage: { nonCachedIoTokens: 8000, equivalentTokens: 16000 }, reviewerTokenShare: 0 },
          evaluation: { finalGrade: { total_score: 58, strict_pass: false }, diagnostics: { totalEchoes: 0, transitions: 0, regressions: 0, reviewerCalibrationError: null, falseAccept: false, saturatedExtraEchoes: 0, trajectory: [] } },
        },
        {
          taskId: 'ro-01-canary-sched',
          modeId: 'default',
          metrics: { parentUsage: { nonCachedIoTokens: 28000 }, treeUsage: { nonCachedIoTokens: 36000, equivalentTokens: 76000 }, reviewerTokenShare: 0.22 },
          evaluation: { finalGrade: { total_score: 84, strict_pass: true }, diagnostics: { totalEchoes: 4, transitions: 3, regressions: 0, reviewerCalibrationError: 4.5, falseAccept: false, saturatedExtraEchoes: 0, trajectory: [{ externalScore: 62 }, { externalScore: 75 }, { externalScore: 84 }, { externalScore: 84 }] } },
        },
        {
          taskId: 'ro-01-canary-sched',
          modeId: 'deep',
          metrics: { parentUsage: { nonCachedIoTokens: 42000 }, treeUsage: { nonCachedIoTokens: 56000, equivalentTokens: 116000 }, reviewerTokenShare: 0.25 },
          evaluation: { finalGrade: { total_score: 100, strict_pass: true }, diagnostics: { totalEchoes: 6, transitions: 5, regressions: 0, reviewerCalibrationError: 3.2, falseAccept: false, saturatedExtraEchoes: 0, trajectory: [{ externalScore: 62 }, { externalScore: 78 }, { externalScore: 84 }, { externalScore: 91 }, { externalScore: 96 }, { externalScore: 100 }] } },
        },
      ],
    })

    assert.equal(summary.byMode['default'].gainVsOff, 26)
    assert.equal(summary.byMode['deep'].gainVsDefault, 16)
    assert.ok(summary.targetChecks.every((c: { passed: boolean }) => c.passed))

    const md = renderMarkdownReport(summary)
    assert.match(md, /supermax-bench Benchmark Summary Report/)
    assert.match(md, /\*\*PASS\*\*/)

    const svg = renderBenchmarkSummarySvg(summary)
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.match(svg, /Tier 4 \(4E\)/)
    assert.match(svg, /Tier 8 \(8E\)/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Route A RRSI regularizer screens leaked tokens / bloated overlays and selects GEPA Pareto winner', () => {
  assert.ok(computeAnnealedEditBudget(2) < computeAnnealedEditBudget(0))

  const leaked = screenCandidateRegularization(
    { passScore: 8.5, policyGuidance: 'Remember to check merkle_wal and canary rules!', reviewerGuidance: '' },
    { generation: 1, forbiddenTokens: EVO_MANIFEST.forbiddenLeakageTokens },
  )
  assert.equal(leaked.accepted, false)
  assert.match(leaked.reasons.join(','), /task_specific_leakage/)

  const bloated = screenCandidateRegularization(
    { passScore: 8.5, policyGuidance: 'x'.repeat(1200), reviewerGuidance: '' },
    { generation: 1, forbiddenTokens: [] },
  )
  assert.equal(bloated.accepted, false)
  assert.match(bloated.reasons.join(','), /overlay_exceeds_annealed_budget/)

  const clean = screenCandidateRegularization(
    {
      passScore: 8.5,
      policyGuidance: 'Write exhaustive programmatic checks inside verifier_command for discrete constraints.',
      reviewerGuidance: 'Audit verifier_command completeness before awarding > 9.0.',
    },
    { generation: 1, forbiddenTokens: EVO_MANIFEST.forbiddenLeakageTokens },
  )
  assert.equal(clean.accepted, true)

  const candidates = [
    {
      id: 'base',
      generation: 0,
      overlayChars: 0,
      metrics: { scoreMean: 82, strictPassRate: 0.67, falseAcceptRate: 0.0, echoRegressionRate: 0.1, treeNonCachedMean: 38000 },
    },
    {
      id: 'dominated',
      generation: 1,
      overlayChars: 200,
      metrics: { scoreMean: 80, strictPassRate: 0.67, falseAcceptRate: 0.1, echoRegressionRate: 0.15, treeNonCachedMean: 45000 },
    },
    {
      id: 'pareto-winner',
      generation: 1,
      overlayChars: 180,
      metrics: { scoreMean: 94, strictPassRate: 1.0, falseAcceptRate: 0.0, echoRegressionRate: 0.0, treeNonCachedMean: 41000 },
    },
  ]
  const frontier = computeParetoFrontier(candidates)
  assert.equal(frontier.some((c) => c.id === 'dominated'), false)
  assert.equal(frontier.some((c) => c.id === 'pareto-winner'), true)

    const winner = selectWinningCandidate(candidates, 'base')
    assert.equal(winner?.id, 'pareto-winner')
    assert.equal(winner?.promoted, true)
})

test('chromium-dom-probe renders multi-viewport HTML & SVG geometry deterministically', async () => {
  const root = mkdtempSync(join(tmpdir(), 'smx-probe-'))
  try {
    const htmlFile = join(root, 'sample.html')
    writeFileSync(
      htmlFile,
      '<!DOCTYPE html><html><body style="margin:0"><div id="box" style="width:50%;height:40px;background:#fff;color:#111">hello</div></body></html>',
    )
    const res = await probeDocumentInChromium({
      targetPath: htmlFile,
      viewports: [
        { name: 'wide', width: 1000, height: 600 },
        { name: 'narrow', width: 500, height: 600 },
      ],
      probeExpression: '(vp) => ({ w: document.getElementById("box").getBoundingClientRect().width, vw: vp.width })',
    })
    assert.deepEqual(res.viewports['wide'], { w: 500, vw: 1000 })
    assert.deepEqual(res.viewports['narrow'], { w: 250, vw: 500 })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

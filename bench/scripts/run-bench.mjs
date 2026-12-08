#!/usr/bin/env node
/**
 * Benchmark runner for SuperMax (`smoke` / `canary` / `quick` / `full`).
 *
 * Supports parallel isolated workspace execution via `--concurrency <N>`.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { aggregateBenchmarkRuns, renderMarkdownReport } from '../lib/report.mjs'
import { renderBenchmarkSummarySvg } from '../lib/plot.mjs'
import { evaluateRunDeliverables, resolvePythonCommand } from '../lib/scorer.mjs'
import { collectFullTreeMetrics } from '../lib/tree-metrics.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(benchRoot, 'manifest.json'), 'utf8'))

function parseArgs(argv) {
  const opts = {
    preset: 'canary',
    tasks: null,
    modes: null,
    repeats: null,
    concurrency: 1,
    outDir: null,
    dshBin: process.env.DSH_BIN || 'dsh',
    profile: process.env.DSH_PROFILE || '',
    dshHome: process.env.DSH_HOME || '',
    noObserver: false,
    dryRun: false,
    resumeDir: null,
    rescoreDir: null,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--preset') opts.preset = argv[++i]
    else if (a === '--tasks') opts.tasks = argv[++i].split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--modes') opts.modes = argv[++i].split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--repeats') opts.repeats = Number(argv[++i])
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(argv[++i]) || 1)
    else if (a === '--out') opts.outDir = resolve(argv[++i])
    else if (a === '--dsh-bin') opts.dshBin = argv[++i]
    else if (a === '--profile') opts.profile = argv[++i]
    else if (a === '--dsh-home') opts.dshHome = resolve(argv[++i])
    else if (a === '--no-observer') opts.noObserver = true
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--resume') opts.resumeDir = resolve(argv[++i])
    else if (a === '--rescore') opts.rescoreDir = resolve(argv[++i])
    else if (a === '--help' || a === '-h') {
      console.log([
        'Usage: node bench/scripts/run-bench.mjs [options]',
        '',
        'Options:',
        '  --preset <smoke|canary|quick|frontier|full>  Select benchmark tier (default: canary)',
        '  --tasks <id1,id2,...>                Override task list',
        '  --modes <off,tier-2,default,deep>    Override mode list',
        '  --repeats <N>                        Override repeats per (task, mode)',
        '  --concurrency <N>                    Parallel session workers (default: 1)',
        '  --profile <name>                     Pass --profile <name> to dsh',
        '  --dsh-bin <cmd>                      Custom dsh binary (default: dsh)',
        '  --no-observer                        Strip @supermax/bench-observer from patch',
        '  --out <dir>                          Custom output directory',
        '  --resume <dir>                       Resume incomplete benchmark directory',
        '  --rescore <dir>                      Re-run Python scorers & regenerate report offline',
        '  --dry-run                            Print execution matrix & token estimate without API calls',
      ].join('\n'))
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${a}`)
    }
  }
  return opts
}

function buildEffectivePatch(rawPatchPath, stripObserver) {
  const raw = readFileSync(rawPatchPath, 'utf8')
  if (!stripObserver) return raw
  const idx = raw.indexOf('- id: smx-bench-observer')
  return idx >= 0 ? raw.slice(0, idx).trimEnd() + '\n' : raw
}

function estimateCellNonCachedTokens(modeId) {
  const table = {
    'off': 8_500,
    'off-max': 13_000,
    'tier-2': 24_000,
    'default': 42_000,
    'echo-6': 58_000,
    'deep': 82_000,
  }
  return table[modeId] ?? 42_000
}

function spawnAsyncCapture(cmd, args, { cwd, env, timeoutMs }) {
  return new Promise((resolvePromise) => {
    let timedOut = false
    const outChunks = []
    const errChunks = []
    const isPosix = process.platform !== 'win32'
    const child = spawn(cmd, args, {
      cwd,
      env,
      detached: isPosix,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout?.on('data', (b) => outChunks.push(b))
    child.stderr?.on('data', (b) => errChunks.push(b))

    const killTree = () => {
      if (isPosix && child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL')
          return
        } catch {
          /* fallback to direct kill */
        }
      }
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      killTree()
    }, timeoutMs)

    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({
        status: -1,
        timedOut,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: `${Buffer.concat(errChunks).toString('utf8')}\n${err.message}`,
      })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (isPosix && child.pid) {
        // Ensure no background solver/browser grandchildren outlive the session
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          /* already exited */
        }
      }
      resolvePromise({
        status: code ?? -1,
        timedOut,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      })
    })
  })
}

function rescoreExistingDirectory(dirPath) {
  const runsDir = join(dirPath, 'runs')
  if (!existsSync(runsDir)) throw new Error(`No runs/ subdirectory found in ${dirPath}`)
  const planMetaPath = join(dirPath, 'plan.json')
  const planMeta = existsSync(planMetaPath) ? JSON.parse(readFileSync(planMetaPath, 'utf8')) : { preset: 'custom' }

  const taskMap = new Map(manifest.tasks.map((t) => [t.id, t]))
  const collected = []

  for (const cellName of readdirSync(runsDir).sort()) {
    const cellDir = join(runsDir, cellName)
    const recordPath = join(cellDir, 'result.json')
    if (!existsSync(recordPath)) continue
    const prev = JSON.parse(readFileSync(recordPath, 'utf8'))
    const task = taskMap.get(prev.taskId)
    if (!task) continue

    const metaDir = join(cellDir, 'meta')
    const headlessJsonl = join(metaDir, 'headless.jsonl')
    const observerJsonl = join(metaDir, 'observer.jsonl')
    const metrics = existsSync(headlessJsonl)
      ? collectFullTreeMetrics({
          headlessJsonlPath: headlessJsonl,
          observerJsonlPath: observerJsonl,
        })
      : prev.metrics

    const scoreScriptPath = join(benchRoot, task.dir, 'score.py')
    const evaluation = evaluateRunDeliverables({
      scoreScriptPath,
      workspaceDir: join(cellDir, 'workspace'),
      runOutDir: metaDir,
      submits: metrics?.submits ?? prev.metrics?.submits ?? [],
    })
    const updated = { ...prev, metrics, evaluation }
    writeFileSync(recordPath, JSON.stringify(updated, null, 2))
    collected.push(updated)
  }

  const summary = aggregateBenchmarkRuns({
    manifest,
    presetName: planMeta.preset ?? 'rescore',
    runs: collected,
    metadata: planMeta.metadata ?? {},
  })
  writeFileSync(join(dirPath, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(dirPath, 'report.md'), renderMarkdownReport(summary))
  writeFileSync(join(dirPath, 'chart.svg'), renderBenchmarkSummarySvg(summary))
  console.log(`Re-scored ${collected.length} run(s) -> ${join(dirPath, 'report.md')} & chart.svg`)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  resolvePythonCommand()

  if (opts.rescoreDir) {
    rescoreExistingDirectory(opts.rescoreDir)
    return
  }

  const preset = manifest.presets[opts.preset]
  if (!preset) {
    throw new Error(`Unknown preset "${opts.preset}". Valid presets: ${Object.keys(manifest.presets).join(', ')}`)
  }

  const taskIds = opts.tasks ?? preset.tasks
  const modeIds = opts.modes ?? preset.modes
  const repeats = opts.repeats ?? preset.repeats

  const tasks = taskIds.map((id) => {
    const t = manifest.tasks.find((x) => x.id === id)
    if (!t) throw new Error(`Unknown task id: ${id}`)
    return t
  })
  const modes = modeIds.map((id) => {
    const m = manifest.modes.find((x) => x.id === id)
    if (!m) throw new Error(`Unknown mode id: ${id}`)
    return m
  })

  const totalCells = tasks.length * modes.length * repeats
  let estTokens = 0
  for (const _t of tasks) {
    for (const m of modes) estTokens += estimateCellNonCachedTokens(m.id) * repeats
  }

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          benchmarkId: manifest.benchmarkId,
          preset: opts.preset,
          description: preset.description,
          tasks: tasks.map((t) => t.id),
          modes: modes.map((m) => m.id),
          repeats,
          concurrency: opts.concurrency,
          totalSessions: totalCells,
          estimatedFullTreeNonCachedTokens: estTokens,
        },
        null,
        2,
      ),
    )
    return
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outRoot = opts.resumeDir ?? opts.outDir ?? join(benchRoot, 'results', `${stamp}-${opts.preset}`)
  const runsRoot = join(outRoot, 'runs')
  mkdirSync(runsRoot, { recursive: true })

  writeFileSync(
    join(outRoot, 'plan.json'),
    JSON.stringify(
      { preset: opts.preset, tasks: taskIds, modes: modeIds, repeats, concurrency: opts.concurrency, startedAt: new Date().toISOString() },
      null,
      2,
    ),
  )

  const jobs = []
  let idx = 0
  for (const task of tasks) {
    const promptText = readFileSync(join(benchRoot, task.dir, 'prompt.md'), 'utf8')
    const scoreScriptPath = join(benchRoot, task.dir, 'score.py')
    for (const mode of modes) {
      const rawPatchPath = join(benchRoot, mode.patch)
      for (let rep = 1; rep <= repeats; rep++) {
        idx += 1
        jobs.push({ idx, task, promptText, scoreScriptPath, mode, rawPatchPath, rep })
      }
    }
  }

  const results = new Array(jobs.length)
  let cursor = 0

      const executionOrder = jobs
        .map((_, i) => i)
        .sort((a, b) => (jobs[b].mode.expectedEchoes ?? 0) - (jobs[a].mode.expectedEchoes ?? 0) || a - b)

      async function worker() {
        while (cursor < executionOrder.length) {
          const jobIndex = executionOrder[cursor++]
      const { idx: cellNum, task, promptText, scoreScriptPath, mode, rawPatchPath, rep } = jobs[jobIndex]
      const cellId = `${task.id}__${mode.id}__r${rep}`
      const cellDir = join(runsRoot, cellId)
      const resultFile = join(cellDir, 'result.json')

      if (opts.resumeDir && existsSync(resultFile)) {
        console.log(`[${cellNum}/${totalCells}] SKIP (cached) ${cellId}`)
        results[jobIndex] = JSON.parse(readFileSync(resultFile, 'utf8'))
        continue
      }

      const workspaceDir = join(cellDir, 'workspace')
      const metaDir = join(cellDir, 'meta')
      const cellTmpDir = join(metaDir, 'tmp')
      mkdirSync(workspaceDir, { recursive: true })
      mkdirSync(metaDir, { recursive: true })
      mkdirSync(cellTmpDir, { recursive: true })

      const effectivePatchPath = join(metaDir, 'mode.patch.yml')
      writeFileSync(effectivePatchPath, buildEffectivePatch(rawPatchPath, opts.noObserver))

      const headlessJsonl = join(metaDir, 'headless.jsonl')
      const headlessErr = join(metaDir, 'headless.stderr.txt')
      const observerJsonl = join(metaDir, 'observer.jsonl')

      console.log(`[${cellNum}/${totalCells}] RUN  ${cellId} ...`)
      const t0 = Date.now()

      const dshArgs = opts.profile
        ? ['--profile', opts.profile, '--patch', effectivePatchPath, '--json', promptText]
        : ['headless', '--patch', effectivePatchPath, '--json', promptText]

      const childEnv = {
        ...process.env,
        TMPDIR: cellTmpDir,
        TMP: cellTmpDir,
        TEMP: cellTmpDir,
        SMX_BENCH_OUT_DIR: metaDir,
        SMX_BENCH_WORKSPACE: workspaceDir,
        SMX_BENCH_EXPECTED_FILES: task.deliverables.join(','),
        ...(opts.dshHome ? { DSH_HOME: opts.dshHome } : {}),
      }

      const echoes = mode.expectedEchoes ?? 0
      const modeScale = echoes >= 8 ? 3.2 : echoes >= 4 ? 2.2 : echoes >= 2 ? 1.6 : 1.15
      const proc = await spawnAsyncCapture(opts.dshBin, dshArgs, {
        cwd: workspaceDir,
        env: childEnv,
        timeoutMs: Math.round((task.timeoutSec ?? 480) * modeScale * 1000),
      })
      const t1 = Date.now()
      try {
        rmSync(cellTmpDir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }

      writeFileSync(headlessJsonl, proc.stdout)
      writeFileSync(headlessErr, proc.stderr)

      const metrics = collectFullTreeMetrics({
        headlessJsonlPath: headlessJsonl,
        observerJsonlPath: observerJsonl,
        dshHome: opts.dshHome || undefined,
        runStartedAtMs: t0,
        runFinishedAtMs: t1,
      })

      const evaluation = evaluateRunDeliverables({
        scoreScriptPath,
        workspaceDir,
        runOutDir: metaDir,
        submits: metrics.submits,
      })

      const cellRecord = {
        cellId,
        taskId: task.id,
        domain: task.domain,
        modeId: mode.id,
        repeat: rep,
        exitCode: proc.status,
        timedOut: proc.timedOut,
        wallClockSec: Math.round(((t1 - t0) / 1000) * 100) / 100,
        metrics,
        evaluation,
      }
      writeFileSync(resultFile, JSON.stringify(cellRecord, null, 2))
      results[jobIndex] = cellRecord

      console.log(
        `[${cellNum}/${totalCells}] DONE ${cellId} -> score=${evaluation.finalGrade.total_score.toFixed(2)}/100 | strict=${evaluation.finalGrade.strict_pass} | echoes=${evaluation.diagnostics.totalEchoes} | tree_io=${metrics.treeUsage.nonCachedIoTokens} tok | ${cellRecord.wallClockSec}s`,
      )
    }
  }

  const workerCount = Math.min(opts.concurrency, jobs.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))

  const detectedModel = results.find((r) => r?.metrics?.effortsUsed)?.metrics?.plan?.model ?? 'deepseek-flash'
  const summary = aggregateBenchmarkRuns({
    manifest,
    presetName: opts.preset,
    runs: results,
    metadata: { model: detectedModel, totalSessions: results.length, concurrency: opts.concurrency },
  })

  const summaryPath = join(outRoot, 'summary.json')
  const reportPath = join(outRoot, 'report.md')
  const chartPath = join(outRoot, 'chart.svg')
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2))
  writeFileSync(reportPath, renderMarkdownReport(summary))
  writeFileSync(chartPath, renderBenchmarkSummarySvg(summary))

  console.log(`\nBenchmark complete! Report written to:\n  ${reportPath}\n  ${chartPath}\n  ${summaryPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

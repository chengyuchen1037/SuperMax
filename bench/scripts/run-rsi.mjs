#!/usr/bin/env node
/**
 * Route A — Offline Regularized Harness RSI Runner (`npm run bench:rsi`).
 *
 * Supports parallel disjoint evolution task evaluation via `--concurrency <N>`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  computeAnnealedEditBudget,
  computeParetoFrontier,
  extractContrastiveTrajectoryDigest,
  renderCandidatePatchYaml,
  renderRsiMarkdownReport,
  screenCandidateRegularization,
  selectWinningCandidate,
} from '../lib/rsi.mjs'
import { evaluateRunDeliverables, resolvePythonCommand } from '../lib/scorer.mjs'
import { collectFullTreeMetrics } from '../lib/tree-metrics.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evoManifest = JSON.parse(readFileSync(join(benchRoot, 'evo-manifest.json'), 'utf8'))

function parseArgs(argv) {
  const opts = {
    generations: 1,
    candidatesPerGen: 2,
    minEchoes: 4,
    concurrency: 3,
    tasks: null,
    outDir: null,
    dshBin: process.env.DSH_BIN || 'dsh',
    profile: process.env.DSH_PROFILE || '',
    dshHome: process.env.DSH_HOME || '',
    dryRun: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--generations') opts.generations = Number(argv[++i])
    else if (a === '--candidates-per-gen') opts.candidatesPerGen = Number(argv[++i])
    else if (a === '--min-echoes') opts.minEchoes = Number(argv[++i])
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Number(argv[++i]) || 1)
    else if (a === '--tasks') opts.tasks = argv[++i].split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--out') opts.outDir = resolve(argv[++i])
    else if (a === '--dsh-bin') opts.dshBin = argv[++i]
    else if (a === '--profile') opts.profile = argv[++i]
    else if (a === '--dsh-home') opts.dshHome = resolve(argv[++i])
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node bench/scripts/run-rsi.mjs [--generations K] [--candidates-per-gen M] [--concurrency N] [--dry-run]')
      process.exit(0)
    } else {
      throw new Error(`Unknown argument: ${a}`)
    }
  }
  return opts
}

function spawnAsyncCapture(cmd, args, { cwd, env, timeoutMs }) {
  return new Promise((resolvePromise) => {
    let timedOut = false
    const outChunks = []
    const errChunks = []
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout?.on('data', (b) => outChunks.push(b))
    child.stderr?.on('data', (b) => errChunks.push(b))
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
    }, timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({ status: -1, timedOut, stdout: '', stderr: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolvePromise({
        status: code ?? -1,
        timedOut,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      })
    })
  })
}

function createSemaphore(limit) {
  let active = 0
  const queue = []
  return async function withPermit(fn) {
    if (active >= limit) {
      await new Promise((r) => queue.push(r))
    }
    active += 1
    try {
      return await fn()
    } finally {
      active -= 1
      const next = queue.shift()
      if (next) next()
    }
  }
}

async function evaluateCandidateOnEvoTasks(candidate, tasks, genDir, opts, withPermit) {
  mkdirSync(genDir, { recursive: true })
  const patchPath = join(genDir, `${candidate.id}.patch.yml`)
  writeFileSync(patchPath, renderCandidatePatchYaml(candidate, { minEchoes: opts.minEchoes, includeObserver: true }))

  const runs = new Array(tasks.length)
  let cursor = 0

  async function worker() {
    while (cursor < tasks.length) {
      const i = cursor++
      const task = tasks[i]
      const cellDir = join(genDir, 'runs', `${candidate.id}__${task.id}`)
      const wsDir = join(cellDir, 'workspace')
      const metaDir = join(cellDir, 'meta')
      mkdirSync(wsDir, { recursive: true })
      mkdirSync(metaDir, { recursive: true })

      const promptText = readFileSync(join(benchRoot, task.dir, 'prompt.md'), 'utf8')
      const scoreScriptPath = join(benchRoot, task.dir, 'score.py')
      const headlessJsonl = join(metaDir, 'headless.jsonl')
      const observerJsonl = join(metaDir, 'observer.jsonl')

      console.log(`  [RSI Eval] ${candidate.id} on ${task.id} ...`)
      const t0 = Date.now()
      const dshArgs = opts.profile
        ? ['--profile', opts.profile, '--patch', patchPath, '--json', promptText]
        : ['headless', '--patch', patchPath, '--json', promptText]

      const proc = await withPermit(() =>
        spawnAsyncCapture(opts.dshBin, dshArgs, {
          cwd: wsDir,
          env: {
            ...process.env,
            SMX_BENCH_OUT_DIR: metaDir,
            SMX_BENCH_WORKSPACE: wsDir,
            SMX_BENCH_EXPECTED_FILES: task.deliverables.join(','),
            ...(opts.dshHome ? { DSH_HOME: opts.dshHome } : {}),
          },
          timeoutMs: (task.timeoutSec ?? 540) * 1000,
        }),
      )
      const t1 = Date.now()

      writeFileSync(headlessJsonl, proc.stdout)
      writeFileSync(join(metaDir, 'headless.stderr.txt'), proc.stderr)

      const metrics = collectFullTreeMetrics({
        headlessJsonlPath: headlessJsonl,
        observerJsonlPath: observerJsonl,
        dshHome: opts.dshHome || undefined,
        runStartedAtMs: t0,
        runFinishedAtMs: t1,
      })
      const evaluation = evaluateRunDeliverables({
        scoreScriptPath,
        workspaceDir: wsDir,
        runOutDir: metaDir,
        submits: metrics.submits,
      })
      const record = {
        taskId: task.id,
        domain: task.domain,
        wallClockSec: Math.round(((t1 - t0) / 1000) * 100) / 100,
        metrics,
        evaluation,
      }
      writeFileSync(join(cellDir, 'result.json'), JSON.stringify(record, null, 2))
      runs[i] = record
      console.log(
        `    -> ${task.id}: score=${evaluation.finalGrade.total_score.toFixed(2)}/100 | strict=${evaluation.finalGrade.strict_pass} | echoes=${evaluation.diagnostics.totalEchoes} | tok=${metrics.treeUsage.nonCachedIoTokens} | ${record.wallClockSec}s`,
      )
    }
  }

  await Promise.all(Array.from({ length: tasks.length }, () => worker()))

  const digest = extractContrastiveTrajectoryDigest(runs)
  const treeMean = Math.round(
    runs.reduce((a, r) => a + (r.metrics?.treeUsage?.nonCachedIoTokens ?? 0), 0) / Math.max(1, runs.length),
  )
  const overlayChars = (candidate.policyGuidance?.length ?? 0) + (candidate.reviewerGuidance?.length ?? 0)

  return {
    ...candidate,
    overlayChars,
    digest,
    metrics: {
      scoreMean: digest.scoreMean,
      strictPassRate: digest.strictPassRate,
      falseAcceptRate: digest.falseAcceptRate,
      echoRegressionRate: digest.echoRegressionRate,
      meanRce: digest.meanRce,
      treeNonCachedMean: treeMean,
    },
  }
}

function extractJsonArrayFromHeadless(stdout) {
  const lines = String(stdout ?? '').split(/\r?\n/).filter(Boolean)
  let finalText = ''
  for (const line of lines) {
    try {
      const ev = JSON.parse(line)
      if (ev.type === 'final' && typeof ev.text === 'string') finalText = ev.text
      else if (ev.type === 'assistant' && typeof ev.text === 'string') finalText = ev.text
    } catch {
      /* ignore */
    }
  }
  const src = finalText || stdout
  const s = src.indexOf('[')
  const e = src.lastIndexOf(']')
  if (s >= 0 && e > s) {
    return JSON.parse(src.slice(s, e + 1))
  }
  throw new Error('Proposer output did not contain a valid JSON array')
}

function proposeCandidatesViaAgent(parentEntry, generation, count, budgetChars, proposerDir, opts) {
  mkdirSync(proposerDir, { recursive: true })
  const offPatch = join(benchRoot, 'patches', 'off-max.yml')
  const prompt = [
    `You are the **Meta-Harness Regularized RSI Proposer** optimizing a domain-agnostic multi-echo agent verification harness.`,
    `Do NOT call any tools and do NOT mention any benchmark task names or domain nouns (forbidden tokens: ${evoManifest.forbiddenLeakageTokens.join(', ')}).`,
    `Analyze the following structured trajectory diagnostics from Generation ${generation - 1} parent "${parentEntry.id}":`,
    JSON.stringify(parentEntry.digest, null, 2),
    ``,
    `Propose exactly ${count} distinct, generalizable harness candidate overlays under a strict RRSI character budget (policyGuidance + reviewerGuidance <= ${budgetChars} total characters per candidate, passScore in [8.0, 9.0]).`,
    `Focus on: (1) writing exhaustive programmatic solvers/counters inside verifier_command to guarantee global optimality and exact audit totals, (2) preventing false accepts (FAR) and reviewer calibration drift (RCE), and (3) avoiding late-echo regressions (ERR).`,
    `Output ONLY a raw JSON array of ${count} objects matching:`,
    `[{"rationale": "...", "passScore": 8.4, "policyGuidance": "...", "reviewerGuidance": "..."}]`,
  ].join('\n')

  const dshArgs = opts.profile
    ? existsSync(offPatch)
      ? ['--profile', opts.profile, '--patch', offPatch, '--json', prompt]
      : ['--profile', opts.profile, '--json', prompt]
    : existsSync(offPatch)
      ? ['headless', '--patch', offPatch, '--json', prompt]
      : ['headless', '--json', prompt]

  const proc = spawnSync(opts.dshBin, dshArgs, {
    cwd: proposerDir,
    env: { ...process.env, ...(opts.dshHome ? { DSH_HOME: opts.dshHome } : {}) },
    encoding: 'utf8',
    timeout: 240_000,
    maxBuffer: 32 * 1024 * 1024,
  })
  writeFileSync(join(proposerDir, `proposer-gen${generation}.jsonl`), proc.stdout ?? '')

  try {
    const arr = extractJsonArrayFromHeadless(proc.stdout ?? '')
    if (Array.isArray(arr) && arr.length > 0) return arr.slice(0, count)
  } catch (e) {
    console.warn(`  [RSI Proposer] Fallback to deterministic reflection seeds (${e.message})`)
  }

  return [
    {
      rationale: 'Enforce exhaustive programmatic search for discrete optimization & exact token/character counting via verifier_command.',
      passScore: 8.5,
      policyGuidance:
        'For discrete optimization or exact-count constraints, write an exhaustive solver/counter inside verifier_command to prove global optimality and zero audit drift before submitting.',
      reviewerGuidance:
        'Verify that verifier_command checks every coupled constraint, audit total, and adversarial edge case; score <= 7.5 if global optimality or exact counts are unverified.',
    },
    {
      rationale: 'Tighten anti-regression discipline once all hard assertions pass.',
      passScore: 8.2,
      policyGuidance:
        'Preserve passing verifier assertions strictly across echoes; make minimal surgical edits once all hard checks pass.',
      reviewerGuidance:
        'Never request speculative structural rewrites when all acceptance checks and deterministic verifiers pass cleanly at >= 9.2/10.',
    },
  ].slice(0, count)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  resolvePythonCommand()

  const taskIds = opts.tasks ?? evoManifest.tasks.map((t) => t.id)
  const tasks = taskIds.map((id) => {
    const t = evoManifest.tasks.find((x) => x.id === id)
    if (!t) throw new Error(`Unknown evolution task id: ${id}`)
    return t
  })

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          suiteId: evoManifest.suiteId,
          generations: opts.generations,
          candidatesPerGen: opts.candidatesPerGen,
          concurrency: opts.concurrency,
          evoTasks: tasks.map((t) => t.id),
          annealedBudgets: Array.from({ length: opts.generations }, (_, i) => computeAnnealedEditBudget(i + 1)),
          totalCandidateEvaluations: 1 + opts.generations * opts.candidatesPerGen,
        },
        null,
        2,
      ),
    )
    return
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outRoot = opts.outDir ?? join(benchRoot, 'results', `${stamp}-rsi`)
  mkdirSync(outRoot, { recursive: true })

  const withPermit = createSemaphore(opts.concurrency)
  const evaluated = []
  const rejectedByCritic = []

  console.log(`[RSI Gen 0] Evaluating baseline harness on ${tasks.length} disjoint evolution task(s)...`)
  const baseline = await evaluateCandidateOnEvoTasks(
    {
      id: 'gen0-baseline',
      parentId: null,
      generation: 0,
      rationale: 'v0.2.0 Route B baseline harness',
      minEchoes: opts.minEchoes,
      passScore: 8.0,
      policyGuidance: '',
      reviewerGuidance: '',
    },
    tasks,
    join(outRoot, 'gen-00'),
    opts,
    withPermit,
  )
  evaluated.push(baseline)

  for (let gen = 1; gen <= opts.generations; gen++) {
    const frontier = computeParetoFrontier(evaluated)
    const parent = frontier[frontier.length - 1] ?? baseline
    const budget = computeAnnealedEditBudget(gen)
    const genDir = join(outRoot, `gen-${String(gen).padStart(2, '0')}`)
    mkdirSync(genDir, { recursive: true })

    console.log(`\n[RSI Gen ${gen}/${opts.generations}] Proposing ${opts.candidatesPerGen} mutation(s) from parent ${parent.id} (budget=${budget} chars)...`)
    const rawProposals = proposeCandidatesViaAgent(parent, gen, opts.candidatesPerGen, budget, join(genDir, 'proposer'), opts)

    const acceptedCandidates = []
    for (let idx = 0; idx < rawProposals.length; idx++) {
      const raw = rawProposals[idx] ?? {}
      const cand = {
        id: `gen${gen}-cand${idx + 1}`,
        parentId: parent.id,
        generation: gen,
        rationale: String(raw.rationale ?? ''),
        minEchoes: opts.minEchoes,
        passScore: typeof raw.passScore === 'number' ? Math.round(raw.passScore * 10) / 10 : 8.0,
        policyGuidance: String(raw.policyGuidance ?? '').trim(),
        reviewerGuidance: String(raw.reviewerGuidance ?? '').trim(),
      }

      const critic = screenCandidateRegularization(cand, {
        generation: gen,
        budgetChars: budget,
        forbiddenTokens: evoManifest.forbiddenLeakageTokens,
      })

      if (!critic.accepted) {
        console.log(`  [RRSI Critic] REJECTED ${cand.id}: ${critic.reasons.join(', ')}`)
        rejectedByCritic.push({ id: cand.id, generation: gen, reasons: critic.reasons, candidate: cand })
        continue
      }

      acceptedCandidates.push(cand)
    }

    const genEvaluated = await Promise.all(
      acceptedCandidates.map((cand) => evaluateCandidateOnEvoTasks(cand, tasks, genDir, opts, withPermit)),
    )
    evaluated.push(...genEvaluated)
  }

  const paretoFrontier = computeParetoFrontier(evaluated)
  const winner = selectWinningCandidate(evaluated, 'gen0-baseline')

  const summary = {
    suiteId: evoManifest.suiteId,
    generatedAt: new Date().toISOString(),
    generations: opts.generations,
    evoTasks: tasks.map((t) => t.id),
    evaluated,
    rejectedByCritic,
    paretoFrontier,
    winner,
  }

  writeFileSync(join(outRoot, 'rsi-summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(outRoot, 'rsi-report.md'), renderRsiMarkdownReport(summary))
  if (winner) {
    writeFileSync(join(outRoot, 'winner.patch.yml'), renderCandidatePatchYaml(winner, { minEchoes: opts.minEchoes }))
  }
  console.log(`\nRoute A Regularized RSI complete! Winner: ${winner?.id} (promoted=${winner?.promoted})\nReport: ${join(outRoot, 'rsi-report.md')}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

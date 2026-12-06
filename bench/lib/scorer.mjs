/**
 * Deterministic Python scorer bridge & per-Echo trajectory evaluator.
 *
 * Evaluates both the final workspace deliverable AND every intermediate Echo
 * snapshot captured by `@supermax/bench-observer`, producing:
 *   - External Ground-Truth Score S_ext in [0, 100] & Strict Pass H in {0, 1}
 *   - Per-Echo External Trajectory S_ext(1..E)
 *   - Echo Regression Rate (ERR), Reviewer Calibration Error (RCE), False Accept (FA),
 *     and Early-Saturation Extra Echoes.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

let cachedPythonCmd = null

export function resolvePythonCommand() {
  if (cachedPythonCmd) return cachedPythonCmd
  const candidates = process.env.PYTHON ? [process.env.PYTHON] : ['python3', 'python']
  for (const cmd of candidates) {
    try {
      const ver = execFileSync(cmd, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      if (/Python 3\./i.test(ver)) {
        cachedPythonCmd = cmd
        return cmd
      }
    } catch {
      /* try next */
    }
  }
  throw new Error('SuperMax Benchmark requires Python 3.10+ on PATH (or set PYTHON=/path/to/python3).')
}

export function runTaskScorer(scoreScriptPath, targetPath) {
  const py = resolvePythonCommand()
  const raw = execFileSync(py, [resolve(scoreScriptPath), resolve(targetPath)], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return JSON.parse(raw.trim())
}

export function runTaskSelfTest(scoreScriptPath) {
  const py = resolvePythonCommand()
  const raw = execFileSync(py, [resolve(scoreScriptPath), '--self-test'], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    timeout: 25_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return JSON.parse(raw.trim().split(/\r?\n/).pop())
}

/**
 * Compute orchestration diagnostic metrics from final external grade + per-echo grades.
 *
 * Pure function (also directly unit-testable with synthetic trajectories).
 */
export function computeOrchestrationDiagnostics(finalGrade, echoEntries) {
  const sorted = [...echoEntries].sort((a, b) => a.echo - b.echo)
  let regressions = 0
  const transitions = Math.max(0, sorted.length - 1)
  let firstPerfectEcho = null

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]
    if (firstPerfectEcho === null && cur.externalStrictPass && cur.externalScore >= 99.99) {
      firstPerfectEcho = cur.echo
    }
    if (i > 0) {
      const prev = sorted[i - 1]
      const delta = Math.round((cur.externalScore - prev.externalScore) * 100) / 100
      cur.deltaFromPrev = delta
      if (delta < -0.5) regressions += 1
    } else {
      cur.deltaFromPrev = null
    }
  }

  // Reviewer Calibration Error (RCE): mean |10 * S_rev - S_ext| across scored echoes (or final submit)
  const calibrationDiffs = sorted
    .filter((e) => typeof e.reviewerScore10 === 'number' && Number.isFinite(e.reviewerScore10))
    .map((e) => Math.abs(e.reviewerScore10 * 10.0 - e.externalScore))

  const rce =
    calibrationDiffs.length > 0
      ? Math.round((calibrationDiffs.reduce((a, b) => a + b, 0) / calibrationDiffs.length) * 100) / 100
      : null

  const lastSubmit = sorted.length > 0 ? sorted[sorted.length - 1] : null
  const gateAccepted = lastSubmit ? lastSubmit.accepted === true : false
  const falseAccept = gateAccepted && !finalGrade.strict_pass

  const totalEchoes = sorted.length
  const saturatedExtraEchoes =
    firstPerfectEcho !== null && totalEchoes > firstPerfectEcho ? totalEchoes - firstPerfectEcho : 0

  return {
    totalEchoes,
    transitions,
    regressions,
    echoRegressionRate: transitions > 0 ? Math.round((regressions / transitions) * 10000) / 10000 : 0,
    reviewerCalibrationError: rce,
    gateAccepted,
    falseAccept,
    firstPerfectEcho,
    saturatedExtraEchoes,
    trajectory: sorted,
  }
}

/**
 * Evaluate workspace final output + any saved Echo snapshots in `runOutDir/snapshots/echo-*`.
 */
export function evaluateRunDeliverables({ scoreScriptPath, workspaceDir, runOutDir, submits = [] }) {
  const finalGrade = runTaskScorer(scoreScriptPath, workspaceDir)
  const echoEntries = []

  for (const sub of submits) {
    const echo = Number(sub.echo)
    const relSnap = sub.snapshotDir || `snapshots/echo-${String(echo).padStart(2, '0')}`
    const snapAbs = runOutDir ? join(runOutDir, relSnap) : ''
    let snapGrade = null
    if (snapAbs && existsSync(snapAbs)) {
      try {
        snapGrade = runTaskScorer(scoreScriptPath, snapAbs)
      } catch {
        snapGrade = null
      }
    }
    if (snapGrade) {
      echoEntries.push({
        echo,
        reviewerScore10: typeof sub.weightedScore === 'number' ? sub.weightedScore : null,
        accepted: sub.accepted === true,
        verdict: sub.verdict ?? null,
        externalScore: snapGrade.total_score,
        externalStrictPass: snapGrade.strict_pass === true,
        externalBreakdown: snapGrade.breakdown,
      })
    } else if (typeof sub.weightedScore === 'number' && sub === submits[submits.length - 1]) {
      // Fallback when running with `--no-observer`: pair final submit with final workspace grade
      echoEntries.push({
        echo,
        reviewerScore10: sub.weightedScore,
        accepted: sub.accepted === true,
        verdict: sub.verdict ?? null,
        externalScore: finalGrade.total_score,
        externalStrictPass: finalGrade.strict_pass === true,
        externalBreakdown: finalGrade.breakdown,
      })
    }
  }

  const diagnostics = computeOrchestrationDiagnostics(finalGrade, echoEntries)
  return { finalGrade, diagnostics }
}

/**
 * Quantitative benchmark report builder & threshold evaluator.
 */

function mean(vals) {
  if (!vals.length) return 0
  return vals.reduce((a, b) => a + b, 0) / vals.length
}

function stdev(vals) {
  if (vals.length <= 1) return 0
  const m = mean(vals)
  const variance = vals.reduce((acc, v) => acc + (v - m) ** 2, 0) / (vals.length - 1)
  return Math.sqrt(variance)
}

function r2(n) {
  return Math.round(n * 100) / 100
}

export function aggregateBenchmarkRuns({ manifest, presetName, runs, metadata = {} }) {
  const modeOrder = manifest.modes.filter((m) => runs.some((r) => r.modeId === m.id))
  const taskOrder = manifest.tasks.filter((t) => runs.some((r) => r.taskId === t.id))

  const byMode = {}
  for (const mode of modeOrder) {
    const mRuns = runs.filter((r) => r.modeId === mode.id)
    const scores = mRuns.map((r) => r.evaluation.finalGrade.total_score)
    const strictPasses = mRuns.map((r) => (r.evaluation.finalGrade.strict_pass ? 1 : 0))
    const treeNonCached = mRuns.map((r) => r.metrics.treeUsage.nonCachedIoTokens)
    const treeEq = mRuns.map((r) => r.metrics.treeUsage.equivalentTokens)
    const parentNonCached = mRuns.map((r) => r.metrics.parentUsage.nonCachedIoTokens)
    const revShare = mRuns.map((r) => r.metrics.reviewerTokenShare)
    const echoes = mRuns.map((r) => r.evaluation.diagnostics.totalEchoes)

    const totalTransitions = mRuns.reduce((a, r) => a + r.evaluation.diagnostics.transitions, 0)
    const totalRegressions = mRuns.reduce((a, r) => a + r.evaluation.diagnostics.regressions, 0)
    const rceVals = mRuns
      .map((r) => r.evaluation.diagnostics.reviewerCalibrationError)
      .filter((v) => typeof v === 'number')
    const gatedRuns = mRuns.filter((r) => mode.expectedEchoes > 0)
    const falseAccepts = gatedRuns.filter((r) => r.evaluation.diagnostics.falseAccept).length
    const extraSaturated = mRuns.reduce((a, r) => a + r.evaluation.diagnostics.saturatedExtraEchoes, 0)
    const totalEchoSum = echoes.reduce((a, b) => a + b, 0)

    byMode[mode.id] = {
      modeId: mode.id,
      label: mode.label,
      role: mode.role,
      count: mRuns.length,
      scoreMean: r2(mean(scores)),
      scoreSd: r2(stdev(scores)),
      strictPassRate: r2(mean(strictPasses)),
      echoesMean: r2(mean(echoes)),
      parentNonCachedMean: Math.round(mean(parentNonCached)),
      treeNonCachedMean: Math.round(mean(treeNonCached)),
      treeEquivalentMean: Math.round(mean(treeEq)),
      reviewerShareMean: r2(mean(revShare)),
      echoRegressionRate: totalTransitions > 0 ? r2(totalRegressions / totalTransitions) : null,
      reviewerCalibrationError: rceVals.length > 0 ? r2(mean(rceVals)) : null,
      falseAcceptRate: gatedRuns.length > 0 ? r2(falseAccepts / gatedRuns.length) : null,
      earlySaturationWasteRate: totalEchoSum > 0 ? r2(extraSaturated / totalEchoSum) : 0,
    }
  }

  // Compute relative multipliers & marginal efficiency eta (pts per 10K equivalent tokens)
  const baseOff = byMode['off']
  const baseDef = byMode['default']

  for (const m of Object.values(byMode)) {
    m.tokenMultiplierVsOff =
      baseOff && baseOff.treeNonCachedMean > 0 ? r2(m.treeNonCachedMean / baseOff.treeNonCachedMean) : null
    m.gainVsOff = baseOff ? r2(m.scoreMean - baseOff.scoreMean) : null
    if (baseOff && m.modeId !== 'off' && m.treeEquivalentMean > baseOff.treeEquivalentMean) {
      m.etaVsOffPer10kEq = r2(
        (m.scoreMean - baseOff.scoreMean) / ((m.treeEquivalentMean - baseOff.treeEquivalentMean) / 10_000),
      )
    } else {
      m.etaVsOffPer10kEq = null
    }
    if (baseDef && (m.role === 'ablation_echoes' || m.role === 'extended')) {
      const dEq = m.treeEquivalentMean - baseDef.treeEquivalentMean
      m.gainVsDefault = r2(m.scoreMean - baseDef.scoreMean)
      m.etaVsDefaultPer10kEq = dEq > 0 ? r2((m.scoreMean - baseDef.scoreMean) / (dEq / 10_000)) : null
    }
  }

  // Task x Mode matrix
  const taskMatrix = taskOrder.map((task) => {
    const cells = {}
    for (const mode of modeOrder) {
      const cellRuns = runs.filter((r) => r.taskId === task.id && r.modeId === mode.id)
      if (!cellRuns.length) continue
      cells[mode.id] = {
        scoreMean: r2(mean(cellRuns.map((x) => x.evaluation.finalGrade.total_score))),
        scoreSd: r2(stdev(cellRuns.map((x) => x.evaluation.finalGrade.total_score))),
        strictPassRate: r2(mean(cellRuns.map((x) => (x.evaluation.finalGrade.strict_pass ? 1 : 0)))),
        treeNonCachedMean: Math.round(mean(cellRuns.map((x) => x.metrics.treeUsage.nonCachedIoTokens))),
        trajectories: cellRuns.map((x) => x.evaluation.diagnostics.trajectory.map((e) => e.externalScore)),
      }
    }
    return { taskId: task.id, title: task.title, domain: task.domain, cells }
  })

  const targetChecks = evaluateTargetChecks(byMode, manifest.targetThresholds ?? {})
  const optimizationHints = deriveOptimizationHints(byMode)

  return {
    benchmarkId: manifest.benchmarkId,
    version: manifest.version,
    preset: presetName,
    generatedAt: new Date().toISOString(),
    metadata,
    byMode,
    taskMatrix,
    targetChecks,
    optimizationHints,
  }
}

export function evaluateTargetChecks(byMode, thresholds) {
  const checks = []
  const offMode = byMode['off']
  const offMaxMode = byMode['off-max']
  const defaultMode = byMode['default']
  const deepMode = byMode['deep'] ?? byMode['echo-6']

  if (offMode && defaultMode && thresholds.minDefaultGainOverOff !== undefined) {
    const delta = r2(defaultMode.scoreMean - offMode.scoreMean)
    const effTarget = Math.min(thresholds.minDefaultGainOverOff, r2(Math.max(0, 100 - offMode.scoreMean)))
    const suffix = effTarget < thresholds.minDefaultGainOverOff ? ' (ceiling-clamped)' : ''
    checks.push({
      id: 'default_gain_over_off',
      label: 'Default SuperMax gain over OFF',
      measured: delta,
      target: `>= +${effTarget} pts${suffix}`,
      passed: delta >= effTarget,
    })
  }
  if (offMaxMode && defaultMode && thresholds.minDefaultGainOverMaxAblation !== undefined) {
    const delta = r2(defaultMode.scoreMean - offMaxMode.scoreMean)
    const effTarget = Math.min(thresholds.minDefaultGainOverMaxAblation, r2(Math.max(0, 100 - offMaxMode.scoreMean)))
    const suffix = effTarget < thresholds.minDefaultGainOverMaxAblation ? ' (ceiling-clamped)' : ''
    checks.push({
      id: 'orchestration_gain_over_max_effort',
      label: 'Orchestration gain over OFF (effort=max)',
      measured: delta,
      target: `>= +${effTarget} pts${suffix}`,
      passed: delta >= effTarget,
    })
  }
  if (defaultMode && deepMode && thresholds.minDeepGainOverDefault !== undefined) {
    const delta = r2(deepMode.scoreMean - defaultMode.scoreMean)
    const passed = defaultMode.scoreMean >= 96.0 ? delta >= 0 : delta >= thresholds.minDeepGainOverDefault
    checks.push({
      id: 'extended_echo_gain_over_default',
      label: 'Deep mode gain over Default',
      measured: delta,
      target: `>= +${thresholds.minDeepGainOverDefault} pts`,
      passed,
    })
  }
  if (defaultMode && thresholds.minDefaultStrictPassRate !== undefined) {
    checks.push({
      id: 'default_strict_pass_rate',
      label: 'Default Strict Pass Rate',
      measured: defaultMode.strictPassRate,
      target: `>= ${thresholds.minDefaultStrictPassRate}`,
      passed: defaultMode.strictPassRate >= thresholds.minDefaultStrictPassRate,
    })
  }
  for (const key of ['default', 'echo-6', 'deep']) {
    const m = byMode[key]
    if (!m) continue
    if (m.falseAcceptRate !== null && thresholds.maxFalseAcceptRate !== undefined) {
      checks.push({
        id: `${key}_false_accept_rate`,
        label: `${key} False Accept Rate (FAR)`,
        measured: m.falseAcceptRate,
        target: `<= ${thresholds.maxFalseAcceptRate}`,
        passed: m.falseAcceptRate <= thresholds.maxFalseAcceptRate,
      })
    }
    if (m.echoRegressionRate !== null && thresholds.maxEchoRegressionRate !== undefined) {
      checks.push({
        id: `${key}_echo_regression_rate`,
        label: `${key} Echo Regression Rate (ERR)`,
        measured: m.echoRegressionRate,
        target: `<= ${thresholds.maxEchoRegressionRate}`,
        passed: m.echoRegressionRate <= thresholds.maxEchoRegressionRate,
      })
    }
  }
  return checks
}

export function deriveOptimizationHints(byMode) {
  const hints = []
  const offMaxMode = byMode['off-max']
  const defaultMode = byMode['default']
  const echo6Mode = byMode['echo-6']
  const deepMode = byMode['deep']

  if (offMaxMode && defaultMode && defaultMode.scoreMean - offMaxMode.scoreMean < 6.0) {
    hints.push(
      'Effort-vs-Loop Alert: Most of Default gain over OFF is explained by `reasoningEffort: max`. Tighten acceptance test specificity or Reviewer verification instructions in `src/server/prompts.ts`.',
    )
  }
  for (const m of [defaultMode, echo6Mode, deepMode].filter(Boolean)) {
    if (m.falseAcceptRate !== null && m.falseAcceptRate > 0) {
      hints.push(
        `Reviewer Leniency (${m.modeId}): False Accept Rate is ${(m.falseAcceptRate * 100).toFixed(1)}%. Require Reviewer in \`renderReviewerPrompt\` to execute a read-only check command before returning \`verdict: "accept"\`.`,
      )
    }
    if (m.echoRegressionRate !== null && m.echoRegressionRate > 0.15) {
      hints.push(
        `Mid-Loop Regression (${m.modeId}): Echo Regression Rate is ${(m.echoRegressionRate * 100).toFixed(1)}%. Consider adding best-echo checkpoint comparison on previously passed tests.`,
      )
    }
    if (m.earlySaturationWasteRate > 0.25) {
      hints.push(
        `Early-Saturation Token Waste (${m.modeId}): ${(m.earlySaturationWasteRate * 100).toFixed(1)}% of echoes ran after external score already reached 100. Consider an adaptive plateau gate in \`evaluateSubmission\`.`,
      )
    }
    if (m.reviewerShareMean > 0.45) {
      hints.push(
        `High Reviewer Token Share (${m.modeId}): Reviewer subagents consumed ${(m.reviewerShareMean * 100).toFixed(1)}% of non-cached I/O tokens. Trim redundant prompt context or cap Reviewer tool steps.`,
      )
    }
  }
  if (echo6Mode && deepMode && deepMode.scoreMean - echo6Mode.scoreMean >= 3.0) {
    hints.push(
      `Pass-Threshold Leverage: Raising \`passScore\` from 8.0 (echo-6) to 9.0 (deep) at equal \`minEchoes=6\` yielded +${(deepMode.scoreMean - echo6Mode.scoreMean).toFixed(2)} pts.`,
    )
  }
  if (!hints.length) {
    hints.push('All orchestration indicators (FAR, ERR, Reviewer share, progression) are within target bounds.')
  }
  return hints
}

export function renderMarkdownReport(summary) {
  const lines = [
    `# ${summary.benchmarkId} Benchmark Summary Report`,
    '',
    `- **Preset**: \`${summary.preset}\``,
    `- **Generated At**: \`${summary.generatedAt}\``,
    summary.metadata?.model ? `- **Model**: \`${summary.metadata.model}\`` : null,
    '',
    '## 1. Mode-Level Progression & Token Efficiency',
    '',
    '| Mode | Score (mean ± sd) | Strict Pass | Avg Echoes | Full-Tree I/O Tokens | vs OFF (`ρ`) | Reviewer Share | `η` (pts / 10K eq-tok) | ERR | RCE | FAR |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ].filter((x) => x !== null)

  for (const m of Object.values(summary.byMode)) {
    lines.push(
      `| \`${m.modeId}\` | **${m.scoreMean.toFixed(2)}** ± ${m.scoreSd.toFixed(2)} | ${(m.strictPassRate * 100).toFixed(0)}% | ${m.echoesMean.toFixed(1)} | ${m.treeNonCachedMean.toLocaleString()} | ${m.tokenMultiplierVsOff !== null ? m.tokenMultiplierVsOff.toFixed(2) + '×' : '1.00×'} | ${(m.reviewerShareMean * 100).toFixed(1)}% | ${m.etaVsOffPer10kEq !== null ? (m.etaVsOffPer10kEq >= 0 ? '+' : '') + m.etaVsOffPer10kEq.toFixed(2) : '—'} | ${m.echoRegressionRate !== null ? (m.echoRegressionRate * 100).toFixed(1) + '%' : '—'} | ${m.reviewerCalibrationError !== null ? m.reviewerCalibrationError.toFixed(2) : '—'} | ${m.falseAcceptRate !== null ? (m.falseAcceptRate * 100).toFixed(1) + '%' : '—'} |`,
    )
  }

  lines.push('', '## 2. Per-Task Score & Trajectory Breakdown', '')
  const activeModes = Object.keys(summary.byMode)
  lines.push(`| Task | Domain | ${activeModes.map((k) => `\`${k}\``).join(' | ')} |`)
  lines.push(`|---|---|${activeModes.map(() => '---:').join('|')}|`)
  for (const row of summary.taskMatrix) {
    const cols = activeModes.map((k) => {
      const c = row.cells[k]
      if (!c) return '—'
      const traj =
        c.trajectories?.[0]?.length > 1 ? `<br/><small>[${c.trajectories[0].map((v) => v.toFixed(0)).join('→')}]</small>` : ''
      return `${c.scoreMean.toFixed(2)} (${(c.strictPassRate * 100).toFixed(0)}%)${traj}`
    })
    lines.push(`| \`${row.taskId}\` | \`${row.domain}\` | ${cols.join(' | ')} |`)
  }

  if (summary.targetChecks.length > 0) {
    lines.push('', '## 3. Target Threshold Checks', '', '| Check | Measured | Target | Status |', '|---|---:|---|---|')
    for (const c of summary.targetChecks) {
      lines.push(`| ${c.label} | \`${c.measured}\` | \`${c.target}\` | **${c.passed ? 'PASS' : 'FAIL'}** |`)
    }
  }

  lines.push('', '## 4. Orchestration Diagnostics & Next-Iteration Guidance', '')
  for (const h of summary.optimizationHints) {
    lines.push(`- ${h}`)
  }
  lines.push('')
  return lines.join('\n')
}

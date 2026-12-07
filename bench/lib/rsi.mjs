/**
 * Route A — Offline Regularized Harness RSI Library (`bench/lib/rsi.mjs`).
 *
 * Synthesizes four core research primitives:
 *   1. Meta-Harness (arXiv:2603.28052): Filesystem Run Store contrastive trace extraction
 *   2. RRSI (arXiv:2609.24972): Temporally annealed edit budget + anti-leakage Critic & bloat Pruner
 *   3. ModularRSI (arXiv:2609.14857): Benchmark-disjoint evolution & module-scoped mutations
 *   4. GEPA / Self-Evolving Agent Harness (arXiv:2610.18813): Multi-objective Pareto frontier & admission gate
 */

function r2(n) {
  return Math.round(n * 100) / 100
}

/**
 * Proposal-side temporally annealed edit budget B_k = max(minChars, floor(initialChars * decay^generation)).
 */
export function computeAnnealedEditBudget(generation, initialChars = 900, decay = 0.84, minChars = 240) {
  const g = Math.max(0, Math.floor(generation))
  return Math.max(minChars, Math.floor(initialChars * Math.pow(decay, g)))
}

/**
 * Selection-side RRSI Regularizer (Leakage Critic + Complexity Pruner).
 * Rejects candidates that exceed the annealed text budget, violate passScore bounds,
 * or leak task-specific nouns from evolution or held-out benchmarks.
 */
export function screenCandidateRegularization(candidate, opts = {}) {
  const generation = opts.generation ?? 0
  const budget = opts.budgetChars ?? computeAnnealedEditBudget(generation)
  const forbidden = (opts.forbiddenTokens ?? []).map((t) => String(t).toLowerCase()).filter(Boolean)
  const minPassScore = opts.minPassScore ?? 7.5
  const maxPassScore = opts.maxPassScore ?? 9.4

  const reasons = []
  if (!candidate || typeof candidate !== 'object') {
    return { accepted: false, budgetChars: budget, totalOverlayChars: 0, reasons: ['candidate_not_object'] }
  }

  const policy = typeof candidate.policyGuidance === 'string' ? candidate.policyGuidance.trim() : ''
  const reviewer = typeof candidate.reviewerGuidance === 'string' ? candidate.reviewerGuidance.trim() : ''
  const totalChars = policy.length + reviewer.length

  if (totalChars > budget) {
    reasons.push(`overlay_exceeds_annealed_budget(${totalChars}>${budget})`)
  }

  const passScore = candidate.passScore ?? 8.0
  if (typeof passScore !== 'number' || !Number.isFinite(passScore) || passScore < minPassScore || passScore > maxPassScore) {
    reasons.push(`passScore_out_of_bounds(${passScore})`)
  }

  const combinedLower = `${policy}\n${reviewer}`.toLowerCase()
  const leaked = []
  for (const tok of forbidden) {
    if (tok.length >= 4 && combinedLower.includes(tok)) {
      leaked.push(tok)
    }
  }
  if (leaked.length > 0) {
    reasons.push(`task_specific_leakage(${leaked.join(',')})`)
  }

  return {
    accepted: reasons.length === 0,
    budgetChars: budget,
    totalOverlayChars: totalChars,
    reasons,
  }
}

/**
 * Extract structured contrastive diagnostics from raw Filesystem Run Store cells (Meta-Harness / ModularRSI).
 */
export function extractContrastiveTrajectoryDigest(runs) {
  const episodes = []
  let totalScore = 0
  let strictPassCount = 0
  let falseAcceptCount = 0
  let regressionCount = 0
  let transitionCount = 0
  const rceList = []

  for (const r of runs ?? []) {
    const fg = r.evaluation?.finalGrade ?? { total_score: 0, strict_pass: false, violations: {} }
    const diag = r.evaluation?.diagnostics ?? {
      totalEchoes: 0,
      transitions: 0,
      regressions: 0,
      reviewerCalibrationError: null,
      falseAccept: false,
      trajectory: [],
    }
    const submits = r.metrics?.submits ?? []

    totalScore += fg.total_score
    if (fg.strict_pass) strictPassCount += 1
    if (diag.falseAccept) falseAcceptCount += 1
    regressionCount += diag.regressions ?? 0
    transitionCount += diag.transitions ?? 0
    if (typeof diag.reviewerCalibrationError === 'number') rceList.push(diag.reviewerCalibrationError)

    const traj = (diag.trajectory ?? []).map((e) => ({
      echo: e.echo,
      rev10: e.reviewerScore10,
      ext100: e.externalScore,
      strict: e.externalStrictPass,
      delta: e.deltaFromPrev ?? null,
    }))

    episodes.push({
      taskId: r.taskId,
      domain: r.domain,
      finalScore: fg.total_score,
      strictPass: fg.strict_pass,
      echoes: diag.totalEchoes,
      falseAccept: diag.falseAccept,
      regressions: diag.regressions,
      rce: diag.reviewerCalibrationError,
      treeTokens: r.metrics?.treeUsage?.nonCachedIoTokens ?? 0,
      violationTiers: {
        t1Count: (fg.violations?.tier1 ?? []).length,
        t2Count: (fg.violations?.tier2 ?? []).length,
        t3Count: (fg.violations?.tier3 ?? []).length,
      },
      usedVerifierCount: submits.filter((s) => s.verifierRan === true).length,
      trajectory: traj,
    })
  }

  const n = Math.max(1, (runs ?? []).length)
  return {
    runCount: (runs ?? []).length,
    scoreMean: r2(totalScore / n),
    strictPassRate: r2(strictPassCount / n),
    falseAcceptRate: r2(falseAcceptCount / n),
    echoRegressionRate: transitionCount > 0 ? r2(regressionCount / transitionCount) : 0,
    meanRce: rceList.length > 0 ? r2(rceList.reduce((a, b) => a + b, 0) / rceList.length) : null,
    episodes,
  }
}

/**
 * Multi-objective Pareto dominance check (GEPA):
 * Candidate A dominates B iff A is >= B on all 5 objectives and strictly better on at least one:
 *   1. scoreMean (higher is better)
 *   2. strictPassRate (higher is better)
 *   3. falseAcceptRate (lower is better)
 *   4. echoRegressionRate (lower is better)
 *   5. treeNonCachedMean (lower is better, with 500-token tolerance)
 */
export function dominatesPareto(a, b) {
  const mA = a.metrics
  const mB = b.metrics
  const tokBetterOrEq = mA.treeNonCachedMean <= mB.treeNonCachedMean + 500
  const tokStrictlyBetter = mA.treeNonCachedMean < mB.treeNonCachedMean - 500

  const noWorse =
    mA.scoreMean >= mB.scoreMean &&
    mA.strictPassRate >= mB.strictPassRate &&
    mA.falseAcceptRate <= mB.falseAcceptRate &&
    mA.echoRegressionRate <= mB.echoRegressionRate &&
    tokBetterOrEq

  if (!noWorse) return false

  return (
    mA.scoreMean > mB.scoreMean + 0.05 ||
    mA.strictPassRate > mB.strictPassRate + 0.001 ||
    mA.falseAcceptRate < mB.falseAcceptRate - 0.001 ||
    mA.echoRegressionRate < mB.echoRegressionRate - 0.001 ||
    tokStrictlyBetter
  )
}

/** Compute the non-dominated GEPA Pareto frontier of evaluated harness candidates. */
export function computeParetoFrontier(evaluatedCandidates) {
  return evaluatedCandidates.filter(
    (cand, i) => !evaluatedCandidates.some((other, j) => i !== j && dominatesPareto(other, cand)),
  )
}

/** Compute scalar regularized utility for ranking Pareto-optimal candidates passing admission gates. */
export function computeRegularizedUtility(entry) {
  const m = entry.metrics
  const overlayPenalty = ((entry.overlayChars ?? 0) / 1000) * 1.2
  const tokenCostPenalty = ((m.treeNonCachedMean ?? 0) / 10_000) * 0.45
  return r2(
    m.scoreMean +
      10.0 * m.strictPassRate -
      30.0 * m.falseAcceptRate -
      18.0 * m.echoRegressionRate -
      tokenCostPenalty -
      overlayPenalty,
  )
}

/**
 * Continual validation gate (Self-Evolving Agent Harness):
 * Admits a candidate over baseline ONLY if FAR & ERR stay within safety budgets
 * and regularized utility does not regress.
 */
export function selectWinningCandidate(evaluatedCandidates, baselineId, thresholds = {}) {
  const maxFar = thresholds.maxFalseAcceptRate ?? 0.05
  const maxErr = thresholds.maxEchoRegressionRate ?? 0.15

  const baseline = evaluatedCandidates.find((c) => c.id === baselineId) ?? evaluatedCandidates[0]
  if (!baseline) return null

  const frontier = computeParetoFrontier(evaluatedCandidates)
  const admissible = frontier.filter(
    (c) => c.metrics.falseAcceptRate <= maxFar && c.metrics.echoRegressionRate <= maxErr,
  )
  const pool = admissible.length > 0 ? admissible : [baseline]

  const ranked = [...pool]
    .map((c) => ({ ...c, utility: computeRegularizedUtility(c) }))
    .sort((a, b) => b.utility - a.utility)

  const best = ranked[0]
  const baseUtility = computeRegularizedUtility(baseline)
  if (best.id !== baseline.id && best.utility < baseUtility + 0.25) {
    return { ...baseline, utility: baseUtility, promoted: false }
  }
  return { ...best, promoted: best.id !== baseline.id }
}

function yamlQuote(str) {
  return JSON.stringify(String(str ?? ''))
}

/** Render a `cordis.patch.yml` file for an evolved SuperMax harness candidate. */
export function renderCandidatePatchYaml(candidate, opts = {}) {
  const minEchoes = candidate.minEchoes ?? opts.minEchoes ?? 4
  const softMaxEchoes = Math.max(minEchoes, candidate.softMaxEchoes ?? opts.softMaxEchoes ?? minEchoes * 2)
  const passScore = candidate.passScore ?? 8.0
  const lines = [
    `# Route A Evolved SuperMax Harness Patch (${candidate.id ?? 'candidate'})`,
    `- id: supermax`,
    `  config:`,
    `    defaultOn: true`,
    `    tokenMultiplier: ${minEchoes}`,
    `    minEchoes: ${minEchoes}`,
    `    softMaxEchoes: ${softMaxEchoes}`,
    `    passScore: ${passScore}`,
  ]
  if (candidate.policyGuidance && candidate.policyGuidance.trim()) {
    lines.push(`    policyGuidance: ${yamlQuote(candidate.policyGuidance.trim())}`)
  }
  if (candidate.reviewerGuidance && candidate.reviewerGuidance.trim()) {
    lines.push(`    reviewerGuidance: ${yamlQuote(candidate.reviewerGuidance.trim())}`)
  }
  if (opts.includeObserver !== false) {
    lines.push(`- id: smx-bench-observer`, `  config:`, `    enabled: true`, `    forceMaxEffort: false`)
  }
  return lines.join('\n') + '\n'
}

export function renderRsiMarkdownReport(summary) {
  const lines = [
    `# SuperMax Route A — Regularized Harness RSI Report`,
    ``,
    `- **Generated**: \`${summary.generatedAt}\``,
    `- **Generations**: \`${summary.generations}\``,
    `- **Disjoint Evolution Tasks**: \`${summary.evoTasks.join(', ')}\``,
    `- **Selected Winner**: \`${summary.winner?.id ?? 'N/A'}\` (promoted over baseline: \`${summary.winner?.promoted ?? false}\`)`,
    ``,
    `## Evaluated Candidates & Pareto Status`,
    ``,
    `| Candidate | Gen | Score | Strict Pass | FAR | ERR | RCE | Tree I/O Tok | Overlay Chars | Pareto | Utility |`,
    `|---|---:|---:|---:|---:|---:|---:|---:|---:|:---:|---:|`,
  ]
  const paretoIds = new Set((summary.paretoFrontier ?? []).map((p) => p.id))
  for (const c of summary.evaluated ?? []) {
    const m = c.metrics
    lines.push(
      `| \`${c.id}\` | ${c.generation} | **${m.scoreMean.toFixed(2)}** | ${(m.strictPassRate * 100).toFixed(1)}% | ${(m.falseAcceptRate * 100).toFixed(1)}% | ${(m.echoRegressionRate * 100).toFixed(1)}% | ${m.meanRce !== null && m.meanRce !== undefined ? m.meanRce.toFixed(2) : '—'} | ${m.treeNonCachedMean.toLocaleString()} | ${c.overlayChars ?? 0} | ${paretoIds.has(c.id) ? 'YES' : 'no'} | ${computeRegularizedUtility(c).toFixed(2)} |`,
    )
  }

  if (summary.rejectedByCritic?.length) {
    lines.push(``, `## Rejected by RRSI Regularization Critic / Pruner`, ``)
    for (const rej of summary.rejectedByCritic) {
      lines.push(`- \`${rej.id}\` (Gen ${rej.generation}): ${rej.reasons.join('; ')}`)
    }
  }

  if (summary.winner) {
    lines.push(
      ``,
      `## Winning Harness Configuration (\`${summary.winner.id}\`)`,
      ``,
      `- **Rationale**: ${summary.winner.rationale || 'Baseline protocol'}`,
      `- **\`passScore\`**: \`${summary.winner.passScore ?? 8.0}\``,
      `- **\`policyGuidance\`**: ${summary.winner.policyGuidance ? `\`${summary.winner.policyGuidance}\`` : '*(none)*'}`,
      `- **\`reviewerGuidance\`**: ${summary.winner.reviewerGuidance ? `\`${summary.winner.reviewerGuidance}\`` : '*(none)*'}`,
    )
  }

  return lines.join('\n') + '\n'
}

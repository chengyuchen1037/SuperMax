export function computeAnnealedEditBudget(
  generation: number,
  initialChars?: number,
  decay?: number,
  minChars?: number,
): number

export interface HarnessCandidate {
  id: string
  parentId?: string | null
  generation?: number
  rationale?: string
  minEchoes?: number
  softMaxEchoes?: number
  passScore?: number
  policyGuidance?: string
  reviewerGuidance?: string
}

export function screenCandidateRegularization(
  candidate: unknown,
  opts?: {
    generation?: number
    budgetChars?: number
    forbiddenTokens?: readonly string[]
    minPassScore?: number
    maxPassScore?: number
  },
): {
  accepted: boolean
  budgetChars: number
  totalOverlayChars: number
  reasons: string[]
}

export function extractContrastiveTrajectoryDigest(runs: unknown[]): {
  runCount: number
  scoreMean: number
  strictPassRate: number
  falseAcceptRate: number
  echoRegressionRate: number
  meanRce: number | null
  episodes: any[]
}

export interface EvaluatedCandidate extends HarnessCandidate {
  generation: number
  overlayChars: number
  metrics: {
    scoreMean: number
    strictPassRate: number
    falseAcceptRate: number
    echoRegressionRate: number
    meanRce?: number | null
    treeNonCachedMean: number
  }
}

export function dominatesPareto(a: EvaluatedCandidate, b: EvaluatedCandidate): boolean
export function computeParetoFrontier(evaluatedCandidates: EvaluatedCandidate[]): EvaluatedCandidate[]
export function computeRegularizedUtility(entry: EvaluatedCandidate): number
export function selectWinningCandidate(
  evaluatedCandidates: EvaluatedCandidate[],
  baselineId: string,
  thresholds?: { maxFalseAcceptRate?: number; maxEchoRegressionRate?: number },
): (EvaluatedCandidate & { utility: number; promoted: boolean }) | null

export function renderCandidatePatchYaml(
  candidate: HarnessCandidate,
  opts?: { minEchoes?: number; softMaxEchoes?: number; includeObserver?: boolean },
): string
export function renderRsiMarkdownReport(summary: any): string

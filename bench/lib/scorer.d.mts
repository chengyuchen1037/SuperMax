export interface TaskGrade {
  task_id: string
  domain: string
  total_score: number
  strict_pass: boolean
  breakdown: { tier1: number; tier2: number; tier3: number }
  violations: { tier1: string[]; tier2: string[]; tier3: string[] }
  metrics: Record<string, unknown>
}

export declare function resolvePythonCommand(): string
export declare function runTaskScorer(scoreScriptPath: string, targetPath: string): TaskGrade
export declare function runTaskSelfTest(scoreScriptPath: string): { task_id: string; self_test: string; ladder: number[] }
export declare function computeOrchestrationDiagnostics(
  finalGrade: { total_score: number; strict_pass: boolean },
  echoEntries: Array<{
    echo: number
    reviewerScore10: number | null
    accepted: boolean
    externalScore: number
    externalStrictPass: boolean
  }>,
): {
  totalEchoes: number
  transitions: number
  regressions: number
  echoRegressionRate: number
  reviewerCalibrationError: number | null
  gateAccepted: boolean
  falseAccept: boolean
  firstPerfectEcho: number | null
  saturatedExtraEchoes: number
  trajectory: Array<Record<string, unknown>>
}
export declare function evaluateRunDeliverables(opts: {
  scoreScriptPath: string
  workspaceDir: string
  runOutDir?: string
  submits?: Array<Record<string, unknown>>
}): {
  finalGrade: TaskGrade
  diagnostics: ReturnType<typeof computeOrchestrationDiagnostics>
}

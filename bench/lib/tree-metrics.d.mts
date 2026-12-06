export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  nonCachedIoTokens: number
  equivalentTokens: number
}

export declare function emptyUsage(): TokenUsage
export declare function accumulateUsage(target: TokenUsage, raw: Record<string, unknown>): TokenUsage
export declare function collectFullTreeMetrics(opts: {
  headlessJsonlPath: string
  observerJsonlPath?: string
  dshHome?: string
  runStartedAtMs?: number
  runFinishedAtMs?: number
}): {
  sessionId: string
  finalReason: string | null
  parentSteps: number
  reviewerCount: number
  reviewerSteps: number
  effortsUsed: string[]
  parentUsage: TokenUsage
  reviewerUsage: TokenUsage
  treeUsage: TokenUsage
  reviewerTokenShare: number
  submits: Array<Record<string, unknown>>
}

export declare function aggregateBenchmarkRuns(opts: {
  manifest: Record<string, any>
  presetName: string
  runs: Array<Record<string, any>>
  metadata?: Record<string, unknown>
}): Record<string, any>

export declare function renderMarkdownReport(summary: Record<string, any>): string

export interface ViewportSpec {
  name: string
  width: number
  height: number
}

export function resolveChromiumExecutable(): string

export function probeDocumentInChromium(opts: {
  targetPath: string
  viewports: ViewportSpec[]
  probeExpression: string
  timeoutMs?: number
}): Promise<{
  executable: string
  viewports: Record<string, unknown>
}>

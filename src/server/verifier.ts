/**
 * Synthesized Executable Verifier runner (Route B — Intra-Task Harness Micro-Recursion).
 *
 * Inspired by AutoHarness (arXiv:2603.03329) and Live-SWE-agent: converts soft
 * prose acceptance criteria into a deterministic, repeatable command check run
 * by the host gate BEFORE spawning the independent Reviewer Subagent.
 */
import { spawn } from 'node:child_process'
import { z } from 'zod'

export const verifierReportSchema = z.object({
  ran: z.boolean(),
  command: z.string(),
  passed: z.boolean().nullable(),
  exitCode: z.number().int().nullable(),
  durationMs: z.number().nonnegative(),
  outputSnippet: z.string(),
}).strict()

export type VerifierReport = z.infer<typeof verifierReportSchema>

export function emptyVerifierReport(): VerifierReport {
  return {
    ran: false,
    command: '',
    passed: null,
    exitCode: null,
    durationMs: 0,
    outputSnippet: '',
  }
}

const ANSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g

function cleanOutput(raw: string, maxChars = 2400): string {
  const stripped = raw.replace(ANSI_RE, '').replace(/\r\n/g, '\n').trim()
  if (stripped.length <= maxChars) return stripped
  const half = Math.floor((maxChars - 40) / 2)
  return `${stripped.slice(0, half)}\n... [truncated ${stripped.length - maxChars} chars] ...\n${stripped.slice(-half)}`
}

export async function runExecutableVerifier(opts: {
  command?: string
  cwd: string
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<VerifierReport> {
  const trimmed = typeof opts.command === 'string' ? opts.command.trim() : ''
  if (!trimmed) return emptyVerifierReport()

  const timeoutMs = opts.timeoutMs ?? 25_000
  const t0 = Date.now()

  return await new Promise<VerifierReport>((resolvePromise) => {
    let settled = false
    let timedOut = false
    const chunks: Buffer[] = []
    let totalBytes = 0
    const MAX_CAPTURE_BYTES = 256 * 1024

    const child = spawn(trimmed, {
      cwd: opts.cwd,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        CI: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    })

    const finish = (exitCode: number | null, extraNote = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      const combined = Buffer.concat(chunks).toString('utf8')
      const merged = extraNote ? `${combined}\n${extraNote}`.trim() : combined
      const durationMs = Math.max(0, Date.now() - t0)
      const normalizedCode = typeof exitCode === 'number' ? exitCode : -1
      resolvePromise({
        ran: true,
        command: trimmed.slice(0, 1200),
        passed: !timedOut && normalizedCode === 0,
        exitCode: normalizedCode,
        durationMs,
        outputSnippet: cleanOutput(merged),
      })
    }

    const pushChunk = (buf: Buffer) => {
      if (totalBytes >= MAX_CAPTURE_BYTES) return
      const slice = totalBytes + buf.length > MAX_CAPTURE_BYTES ? buf.subarray(0, MAX_CAPTURE_BYTES - totalBytes) : buf
      chunks.push(slice)
      totalBytes += slice.length
    }

    child.stdout?.on('data', pushChunk)
    child.stderr?.on('data', pushChunk)

    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      finish(-1, `[Verifier timed out after ${timeoutMs}ms]`)
    }, timeoutMs)

    const onAbort = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      finish(-1, '[Verifier aborted]')
    }
    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort()
        return
      }
      opts.signal.addEventListener('abort', onAbort, { once: true })
    }

    child.on('error', (err) => {
      finish(-1, `[Verifier spawn error: ${err.message}]`)
    })

    child.on('close', (code) => {
      finish(code ?? -1)
    })
  })
}

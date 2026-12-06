#!/usr/bin/env node
/**
 * Aggregate token usage & wall-clock metrics from a `dsh headless --json` NDJSON file,
 * merged with `session-dump.mjs` durable log facts.
 */
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [jsonlPath] = process.argv.slice(2)
const here = dirname(fileURLToPath(import.meta.url))
const lines = readFileSync(jsonlPath, 'utf8').split('\n').filter(Boolean)
const rows = lines.map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)

let sessionId = ''
let finalReason = null
let finalTextLen = 0
let stepCount = 0
const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 }

for (const r of rows) {
  if (r.type === 'session') sessionId = r.sessionId
  if (r.type === 'status' && r.phase === 'step_end' && r.usage) {
    stepCount++
    for (const k of Object.keys(usage)) {
      usage[k] += Number(r.usage[k] ?? 0)
    }
  }
  if (r.type === 'final') {
    finalReason = r.reason
    finalTextLen = typeof r.text === 'string' ? r.text.length : 0
  }
}

const dump = sessionId
  ? JSON.parse(execFileSync('node', [join(here, 'session-dump.mjs'), sessionId], { encoding: 'utf8' }))
  : null

console.log(
  JSON.stringify(
    {
      sessionId,
      finalReason,
      finalTextLen,
      parentSteps: stepCount,
      parentUsage: usage,
      audit: dump,
    },
    null,
    2,
  ),
)

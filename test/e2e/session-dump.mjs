#!/usr/bin/env node
// Decode a multi-frame dsh session log (session.v4.jsonl.zstd) and print a comprehensive SuperMax audit summary.
//   node session-dump.mjs <sessionId> [--events]
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'
import { join } from 'node:path'

const [sid, flag] = process.argv.slice(2)
const root = join(process.env.DSH_HOME || join(process.env.HOME || homedir(), '.dsh'), 'sessions')
let file
for (const ws of readdirSync(root)) {
  const f = join(root, ws, sid, 'session.v4.jsonl.zstd')
  if (existsSync(f)) { file = f; break }
}
if (!file) { console.log(JSON.stringify({ sid, error: 'session not found' })); process.exit(1) }

let raw
try {
  raw = execFileSync('zstd', ['-dc', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
} catch {
  raw = zstdDecompressSync(readFileSync(file)).toString('utf8')
}

const events = raw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
const typeOf = (e) => e.type ?? e.event?.type
const dataOf = (e) => e.data ?? e.event?.data

const summary = {
  sid,
  events: events.length,
  turns: 0,
  steps: 0,
  requestEfforts: [],
  selections: [],
  commands: [],
  toolCounts: {},
  supermaxPlans: [],
  supermaxSubmits: [],
  supermaxSteers: 0,
  guardErrors: [],
  subagentCatalogs: 0,
}

for (const e of events) {
  const t = typeOf(e)
  const d = dataOf(e)
  if (t === 'turn/start') summary.turns++
  if (t === 'step/start') summary.steps++
  if (t === 'request/header') {
    summary.requestEfforts.push({
      effort: d?.header?.config?.reasoningEffort,
      defaulted: d?.header?.adapterDefaults?.reasoningEffort === true,
      model: d?.header?.config?.model,
    })
  }
  if (t === 'model/selection') summary.selections.push(d)
  if (t === 'command/run' || t === 'command/done') {
    summary.commands.push({ t, name: d?.name, args: d?.args, kind: d?.kind })
  }
  if (t === 'tool/call') {
    const name = d?.name ?? 'unknown'
    summary.toolCounts[name] = (summary.toolCounts[name] ?? 0) + 1
  }
  if (t === 'tool/result') {
    if (d?.error) summary.guardErrors.push(d.error)
    const sm = d?.meta?.supermax
    if (sm?.kind === 'plan') {
      summary.supermaxPlans.push({
        task_class: sm.plan?.task_class,
        requiredEchoes: sm.requiredEchoes,
        dims: sm.plan?.loss_dimensions?.map((x) => x.name),
        tests: sm.plan?.acceptance_tests?.map((x) => x.id),
      })
    } else if (sm?.kind === 'submit') {
      summary.supermaxSubmits.push({
        echo: sm.echo,
        requiredEchoes: sm.requiredEchoes,
        effectiveClass: sm.effectiveClass,
        weightedScore: sm.weightedScore,
        accepted: sm.accepted,
        verdict: sm.grade?.verdict,
        passedTests: sm.grade?.passed_test_ids,
        failedTests: sm.grade?.failed_test_ids,
        defectsCount: sm.grade?.defects_found?.length ?? 0,
        fixesCount: sm.grade?.required_fixes?.length ?? 0,
      })
    }
  }
  if (t === 'user/message') {
    const src = d?.source ?? d?.message?.source
    if (src?.kind === 'supermax') summary.supermaxSteers++
  }
  if (t === 'subagent/catalog') summary.subagentCatalogs++
}

if (flag === '--events') {
  summary.sample = events.slice(0, 80).map((e) => ({ type: typeOf(e), keys: Object.keys(dataOf(e) ?? {}) }))
}
console.log(JSON.stringify(summary, null, 2))

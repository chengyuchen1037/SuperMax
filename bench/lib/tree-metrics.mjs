/**
 * Full-tree session & token auditor for SuperMax Benchmark.
 *
 * Combines three sources without requiring any changes to SuperMax production code:
 *   1. `dsh headless --json` NDJSON stream (parent step usage & final completion status)
 *   2. `observer.jsonl` emitted by `@supermax/bench-observer` (spawned subagent session IDs,
 *      per-Echo artifact snapshot metadata, and live usage events)
 *   3. Durable `session.v4.jsonl.zstd` logs under `${DSH_HOME || ~/.dsh}/sessions/<ws>/<sid>/`
 *      for both the parent session AND all spawned Reviewer child sessions (`origin === "subagent"`).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

export const DEFAULT_TOKEN_WEIGHTS = {
  input: 1.0,
  cacheRead: 0.1,
  cacheWrite: 1.0,
  output: 4.0,
}

export function emptyUsage() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    nonCachedIoTokens: 0,
    equivalentTokens: 0,
  }
}

export function accumulateUsage(target, rawUsage, weights = DEFAULT_TOKEN_WEIGHTS) {
  if (!rawUsage || typeof rawUsage !== 'object') return target
  const inp = Number(rawUsage.inputTokens ?? rawUsage.input_tokens ?? 0)
  const out = Number(rawUsage.outputTokens ?? rawUsage.output_tokens ?? 0)
  const cr = Number(rawUsage.cacheReadTokens ?? rawUsage.cache_read_tokens ?? 0)
  const cw = Number(rawUsage.cacheWriteTokens ?? rawUsage.cache_write_tokens ?? 0)
  const tot = Number(rawUsage.totalTokens ?? rawUsage.total_tokens ?? inp + out + cr + cw)

  target.inputTokens += inp
  target.outputTokens += out
  target.cacheReadTokens += cr
  target.cacheWriteTokens += cw
  target.totalTokens += tot
  target.nonCachedIoTokens = target.inputTokens + target.outputTokens
  target.equivalentTokens =
    Math.round(
      (target.inputTokens * weights.input +
        target.cacheReadTokens * weights.cacheRead +
        target.cacheWriteTokens * weights.cacheWrite +
        target.outputTokens * weights.output) *
        100,
    ) / 100
  return target
}

export function sumUsages(a, b, weights = DEFAULT_TOKEN_WEIGHTS) {
  const res = emptyUsage()
  accumulateUsage(res, a, weights)
  accumulateUsage(res, b, weights)
  return res
}

export function parseJsonLines(filePath) {
  if (!filePath || !existsSync(filePath)) return []
  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

export function parseHeadlessNdjson(jsonlPath, weights = DEFAULT_TOKEN_WEIGHTS) {
  const rows = parseJsonLines(jsonlPath)
  let sessionId = ''
  let finalReason = null
  let finalTextLen = 0
  let parentSteps = 0
  const parentUsage = emptyUsage()

  for (const r of rows) {
    if (r.type === 'session' && typeof r.sessionId === 'string') {
      sessionId = r.sessionId
    }
    if (r.type === 'status' && r.phase === 'step_end' && r.usage) {
      parentSteps += 1
      accumulateUsage(parentUsage, r.usage, weights)
    }
    if (r.type === 'final') {
      finalReason = r.reason ?? null
      finalTextLen = typeof r.text === 'string' ? r.text.length : 0
    }
  }

  return { sessionId, finalReason, finalTextLen, parentSteps, parentUsage }
}

export function parseObserverLog(observerJsonlPath, weights = DEFAULT_TOKEN_WEIGHTS) {
  const rows = parseJsonLines(observerJsonlPath)
  const subagentSessionIds = new Set()
  const requestHeaders = []
  const echoSnapshots = []
  let planLocked = null
  const subagentObserverUsage = emptyUsage()
  let subagentObserverUsageEvents = 0

  for (const r of rows) {
    if (r.kind === 'session_seen' && r.origin === 'subagent' && r.sessionId) {
      subagentSessionIds.add(r.sessionId)
    }
    if (r.kind === 'request_header') {
      requestHeaders.push({
        sessionId: r.sessionId,
        origin: r.origin,
        model: r.model,
        effort: r.effort,
        defaulted: r.defaulted,
      })
    }
    if (r.kind === 'plan_locked') {
      planLocked = r
    }
    if (r.kind === 'echo_snapshot') {
      echoSnapshots.push(r)
    }
    if (r.kind === 'usage_event' && r.origin === 'subagent' && r.usage) {
      subagentObserverUsageEvents += 1
      accumulateUsage(subagentObserverUsage, r.usage, weights)
    }
  }

  echoSnapshots.sort((a, b) => Number(a.echo) - Number(b.echo))
  return {
    present: rows.length > 0,
    subagentSessionIds: [...subagentSessionIds],
    requestHeaders,
    planLocked,
    echoSnapshots,
    subagentObserverUsageEvents,
    subagentObserverUsage,
  }
}

function decompressMultiFrameZstd(buf) {
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
  const offsets = []
  let pos = 0
  while (pos <= buf.length - 4) {
    const idx = buf.indexOf(magic, pos)
    if (idx === -1) break
    offsets.push(idx)
    pos = idx + 4
  }
  if (offsets.length <= 1) {
    return zstdDecompressSync(buf).toString('utf8')
  }
  const chunks = []
  for (let i = 0; i < offsets.length; i++) {
    const start = offsets[i]
    let end = i + 1 < offsets.length ? offsets[i + 1] : buf.length
    // Strip trailing zstd skippable metadata frames (0x50 0x2a 0x4d 0x18 .. 0x5f 0x2a 0x4d 0x18)
    for (let p = start + 4; p <= end - 8; p++) {
      if ((buf[p] & 0xf0) === 0x50 && buf[p + 1] === 0x2a && buf[p + 2] === 0x4d && buf[p + 3] === 0x18) {
        end = p
        break
      }
    }
    try {
      chunks.push(zstdDecompressSync(buf.subarray(start, end)).toString('utf8'))
    } catch {
      /* skip corrupted/skippable tail */
    }
  }
  return chunks.join('\n')
}

function readCompressedSessionEvents(zstdFilePath) {
  let rawText = ''
  try {
    rawText = execFileSync('zstd', ['-dc', zstdFilePath], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    try {
      rawText = decompressMultiFrameZstd(readFileSync(zstdFilePath))
    } catch {
      return []
    }
  }
  return rawText
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

export function summarizeSessionEvents(events, weights = DEFAULT_TOKEN_WEIGHTS) {
  const typeOf = (e) => e.type ?? e.event?.type
  const dataOf = (e) => e.data ?? e.event?.data

  let origin = 'top'
  let parentSessionId = null
  let turns = 0
  let steps = 0
  let supermaxSteers = 0
  const requestEfforts = []
  const toolCounts = {}
  const supermaxPlans = []
  const supermaxSubmits = []
  const guardErrors = []
  const durableUsage = emptyUsage()
  let durableUsageCount = 0

  for (const e of events) {
    const t = typeOf(e)
    const d = dataOf(e)
    if (t === 'session' || t === 'session/header' || d?.header?.origin || e.origin) {
      if (e.origin) origin = e.origin
      else if (d?.origin) origin = d.origin
      else if (d?.header?.origin) origin = d.header.origin
      if (e.parentSession) parentSessionId = e.parentSession
      else if (e.parentSessionId) parentSessionId = e.parentSessionId
      else if (d?.parentSessionId) parentSessionId = d.parentSessionId
      else if (d?.header?.parentSessionId) parentSessionId = d.header.parentSessionId
    }
    if (t === 'turn/start') turns += 1
    if (t === 'step/start') steps += 1
    if ((t === 'assistant/message' || t === 'step/end' || t === 'response/usage' || t === 'llm/usage') && d?.usage) {
      durableUsageCount += 1
      accumulateUsage(durableUsage, d.usage, weights)
    }
    if (t === 'request/header') {
      requestEfforts.push({
        effort: d?.header?.config?.reasoningEffort ?? null,
        defaulted: d?.header?.adapterDefaults?.reasoningEffort === true,
        model: d?.header?.config?.model ?? null,
      })
    }
    if (t === 'tool/call') {
      const name = d?.name ?? 'unknown'
      toolCounts[name] = (toolCounts[name] ?? 0) + 1
    }
    if (t === 'tool/result') {
      if (d?.error) guardErrors.push(d.error)
      const sm = d?.meta?.supermax
      if (sm?.kind === 'plan') {
        supermaxPlans.push({
          taskClass: sm.plan?.task_class,
          requiredEchoes: sm.requiredEchoes,
          dims: sm.plan?.loss_dimensions?.map((x) => x.name) ?? [],
          tests: sm.plan?.acceptance_tests?.map((x) => x.id) ?? [],
        })
      } else if (sm?.kind === 'submit') {
        supermaxSubmits.push({
          echo: sm.echo,
          requiredEchoes: sm.requiredEchoes,
          effectiveClass: sm.effectiveClass,
          weightedScore: sm.weightedScore,
          accepted: sm.accepted,
          verdict: sm.grade?.verdict ?? null,
          passedTests: sm.grade?.passed_test_ids ?? [],
          failedTests: sm.grade?.failed_test_ids ?? [],
          defectsCount: sm.grade?.defects_found?.length ?? 0,
          fixesCount: sm.grade?.required_fixes?.length ?? 0,
        })
      }
    }
    if (t === 'user/message') {
      const src = d?.source ?? d?.message?.source
      if (src?.kind === 'supermax') supermaxSteers += 1
    }
  }

  return {
    origin,
    parentSessionId,
    turns,
    steps,
    supermaxSteers,
    requestEfforts,
    toolCounts,
    supermaxPlans,
    supermaxSubmits,
    guardErrors,
    durableUsageCount,
    durableUsage,
  }
}

function locateSessionsRoot(customDshHome) {
  const base = customDshHome || process.env.DSH_HOME || join(process.env.HOME || homedir(), '.dsh')
  return join(base, 'sessions')
}

/**
 * Collect complete parent + child subagent metrics for one headless benchmark execution.
 */
export function collectFullTreeMetrics(opts) {
  const {
    headlessJsonlPath,
    observerJsonlPath,
    dshHome,
    runStartedAtMs = 0,
    runFinishedAtMs = Number.MAX_SAFE_INTEGER,
    weights = DEFAULT_TOKEN_WEIGHTS,
  } = opts

  const headless = parseHeadlessNdjson(headlessJsonlPath, weights)
  const observer = parseObserverLog(observerJsonlPath, weights)
  const sessionsRoot = locateSessionsRoot(dshHome)

  let parentDurable = null
  const childSessions = []
  let wsBucketDir = null

  if (headless.sessionId && existsSync(sessionsRoot)) {
    for (const wsEntry of readdirSync(sessionsRoot)) {
      const candidate = join(sessionsRoot, wsEntry, headless.sessionId, 'session.v4.jsonl.zstd')
      if (existsSync(candidate)) {
        wsBucketDir = join(sessionsRoot, wsEntry)
        parentDurable = summarizeSessionEvents(readCompressedSessionEvents(candidate), weights)
        break
      }
    }
  }

  // Discover child subagent sessions inside the isolated workspace session bucket (plus observer-recorded IDs)
  const knownChildIds = new Set(observer.subagentSessionIds)
  if (wsBucketDir && existsSync(wsBucketDir)) {
    for (const sid of readdirSync(wsBucketDir)) {
      if (sid === headless.sessionId) continue
      const zpath = join(wsBucketDir, sid, 'session.v4.jsonl.zstd')
      if (!existsSync(zpath)) continue
      const mtime = statSync(zpath).mtimeMs
      const inWindow = mtime >= runStartedAtMs - 5000 && mtime <= runFinishedAtMs + 10000
      if (!knownChildIds.has(sid) && !inWindow) continue

      const parsed = summarizeSessionEvents(readCompressedSessionEvents(zpath), weights)
      const isChild =
        knownChildIds.has(sid) ||
        parsed.origin === 'subagent' ||
        (headless.sessionId && parsed.parentSessionId === headless.sessionId)
      if (isChild) {
        childSessions.push({ sessionId: sid, ...parsed })
      }
    }
  }

  // Aggregate Reviewer subagent usage (prefer durable session usage if present, else observer live usage)
  let reviewerUsage = emptyUsage()
  let reviewerSteps = 0
  for (const ch of childSessions) {
    reviewerSteps += ch.steps
    if (ch.durableUsageCount > 0) {
      reviewerUsage = sumUsages(reviewerUsage, ch.durableUsage, weights)
    }
  }
  if (reviewerUsage.totalTokens === 0 && observer.subagentObserverUsageEvents > 0) {
    reviewerUsage = observer.subagentObserverUsage
  }

  const parentUsage =
    headless.parentUsage.totalTokens > 0
      ? headless.parentUsage
      : (parentDurable?.durableUsage ?? emptyUsage())

  const treeUsage = sumUsages(parentUsage, reviewerUsage, weights)
  const submits =
    observer.echoSnapshots.length > 0
      ? observer.echoSnapshots
      : (parentDurable?.supermaxSubmits ?? [])

  const parentEfforts =
    parentDurable?.requestEfforts?.length
      ? parentDurable.requestEfforts
      : observer.requestHeaders.filter((h) => h.origin !== 'subagent')

  return {
    sessionId: headless.sessionId,
    finalReason: headless.finalReason,
    finalTextLen: headless.finalTextLen,
    parentSteps: headless.parentSteps || parentDurable?.steps || 0,
    parentTurns: parentDurable?.turns ?? 1,
    supermaxSteers: parentDurable?.supermaxSteers ?? 0,
    reviewerCount: Math.max(childSessions.length, submits.length),
    reviewerSteps,
    effortsUsed: [...new Set(parentEfforts.map((x) => x.effort).filter(Boolean))],
    parentUsage,
    reviewerUsage,
    treeUsage,
    reviewerTokenShare:
      treeUsage.nonCachedIoTokens > 0
        ? Math.round((reviewerUsage.nonCachedIoTokens / treeUsage.nonCachedIoTokens) * 10000) / 10000
        : 0,
    plan: observer.planLocked ?? parentDurable?.supermaxPlans?.[0] ?? null,
    submits,
    toolCounts: parentDurable?.toolCounts ?? {},
    guardErrors: parentDurable?.guardErrors ?? [],
  }
}

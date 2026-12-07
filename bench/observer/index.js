/**
 * @supermax/bench-observer — Test-only host observer for SuperMax benchmarks.
 *
 * Responsibilities:
 *   1. Snapshot workspace deliverables at every `supermax_submit` call so external
 *      deterministic scorers can compute per-Echo score trajectories.
 *   2. Record spawned subagent session IDs (`origin === "subagent"`) and step
 *      usage metadata to `$SMX_BENCH_OUT_DIR/observer.jsonl` for full-tree token accounting.
 *   3. Optionally pin `reasoningEffort` to the model's highest effort (`forceMaxEffort: true`)
 *      when SuperMax is OFF for effort-only ablation runs.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export const name = 'smx-bench-observer'
export const inject = ['agents', 'tools', 'llm']

function parseExpectedFiles(raw) {
  if (!raw || typeof raw !== 'string') return []
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function safeResolveInWorkspace(workspaceDir, candidatePath) {
  if (!candidatePath || typeof candidatePath !== 'string') return null
  const root = resolve(workspaceDir)
  const target = isAbsolute(candidatePath) ? resolve(candidatePath) : resolve(root, candidatePath)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
  return { abs: target, rel: rel.replace(/\\/g, '/') }
}

function copyWorkspaceCandidates(workspaceDir, destDir, relCandidates) {
  const copied = []
  const seen = new Set()
  for (const raw of relCandidates) {
    const resolved = safeResolveInWorkspace(workspaceDir, raw)
    if (!resolved || seen.has(resolved.rel)) continue
    seen.add(resolved.rel)
    try {
      if (!existsSync(resolved.abs)) continue
      const st = statSync(resolved.abs)
      if (!st.isFile() || st.size > 4 * 1024 * 1024) continue
      const outFile = join(destDir, resolved.rel)
      mkdirSync(dirname(outFile), { recursive: true })
      copyFileSync(resolved.abs, outFile)
      copied.push({ path: resolved.rel, bytes: st.size })
    } catch {
      /* ignore transient read errors */
    }
  }
  return copied
}

export function apply(ctx, rawConfig = {}) {
  const outDir = process.env.SMX_BENCH_OUT_DIR ? resolve(process.env.SMX_BENCH_OUT_DIR) : ''
  const workspaceDir = process.env.SMX_BENCH_WORKSPACE
    ? resolve(process.env.SMX_BENCH_WORKSPACE)
    : process.cwd()
  const expectedFiles = parseExpectedFiles(process.env.SMX_BENCH_EXPECTED_FILES)
  const enabled = rawConfig?.enabled === true || Boolean(outDir)
  const forceMaxEffort = rawConfig?.forceMaxEffort === true || process.env.SMX_BENCH_FORCE_MAX_EFFORT === '1'

  if (!enabled && !forceMaxEffort) return

  const logPath = outDir ? join(outDir, 'observer.jsonl') : ''
  if (outDir) {
    try {
      mkdirSync(join(outDir, 'snapshots'), { recursive: true })
    } catch {
      /* ignore */
    }
  }

  function writeRecord(kind, payload) {
    if (!logPath) return
    try {
      appendFileSync(logPath, JSON.stringify({ ts: new Date().toISOString(), kind, ...payload }) + '\n')
    } catch {
      /* best effort */
    }
  }

  const isSubagent = (agentOrSession) => {
    try {
      const session = agentOrSession?.session ?? agentOrSession
      return session?.header?.origin === 'subagent'
    } catch {
      return false
    }
  }

  const sessionIdOf = (session) => {
    try {
      return session?.id ?? session?.header?.id ?? null
    } catch {
      return null
    }
  }

  // ---- Optional ablation helper: lock top-level effort to highest tier when SuperMax is OFF ----
  const maxEffortCache = new Map()
  async function ensureTopLevelMaxEffort(agent, signal) {
    if (!forceMaxEffort || !agent?.model || isSubagent(agent)) return
    const cur = agent.model.current()
    if (!cur) return
    const key = `${cur.provider}\u0000${cur.model}`
    let max = maxEffortCache.get(key)
    if (max === undefined) {
      const info = await ctx.llm.resolveModelInfo(cur.provider, cur.model, signal)
      const efforts = info?.reasoning?.efforts ?? []
      max = efforts.length > 0 ? efforts[efforts.length - 1].id : ''
      maxEffortCache.set(key, max)
    }
    if (max && cur.reasoningEffort !== max) {
      agent.model.select({ ...cur, reasoningEffort: max })
      writeRecord('effort_override', { sessionId: sessionIdOf(agent.session), provider: cur.provider, model: cur.model, effort: max })
    }
  }

  if (forceMaxEffort) {
    ctx.on('agent/created', async (payload) => {
      const agent = payload?.agent ?? payload
      try {
        await ensureTopLevelMaxEffort(agent, payload?.signal)
      } catch (e) {
        ctx.logger.warn('smx-bench-observer: initial max effort override failed: %o', e)
      }
    })
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      ensureTopLevelMaxEffort(payload?.agent, payload?.signal).catch(() => {})
      return decision
    })
  }

  // ---- Track pre-submit artifact paths & pre-review snapshot ----
  let pendingSeq = 0
  let latestPending = null
  const seenSessions = new Set()

  ctx.tools.guard((exec) => {
    if (!enabled || !outDir) return undefined
    const agent = exec?.agent
    if (!agent || isSubagent(agent)) return undefined
    if (exec?.name !== 'supermax_submit') return undefined

    pendingSeq += 1
    const argPaths = Array.isArray(exec?.arguments?.artifact_paths)
      ? exec.arguments.artifact_paths.filter((p) => typeof p === 'string')
      : []
    const candidates = [...expectedFiles, ...argPaths]
    const stagingDir = join(outDir, 'snapshots', `_pending_${String(pendingSeq).padStart(2, '0')}`)
    const copied = copyWorkspaceCandidates(workspaceDir, stagingDir, candidates)
    latestPending = { seq: pendingSeq, stagingDir, candidates, copiedPreReview: copied }
    writeRecord('submit_called', {
      seq: pendingSeq,
      sessionId: sessionIdOf(agent.session),
      argPaths,
      copiedPreReview: copied,
    })
    return undefined
  })

  // ---- Observe session tree & commit finalized Echo snapshots ----
  ctx.on('session/event', (session, event) => {
    if (!enabled || !event) return
    const sid = sessionIdOf(session)
    const origin = session?.header?.origin ?? 'top'
    if (sid && !seenSessions.has(sid)) {
      seenSessions.add(sid)
      writeRecord('session_seen', { sessionId: sid, origin })
    }

    const type = event.type
    const data = event.data
    if (type === 'request/header') {
      writeRecord('request_header', {
        sessionId: sid,
        origin,
        model: data?.header?.config?.model ?? null,
        effort: data?.header?.config?.reasoningEffort ?? null,
        defaulted: data?.header?.adapterDefaults?.reasoningEffort === true,
      })
    }

    if ((type === 'step/end' || type === 'response/usage' || type === 'turn/end') && data?.usage) {
      writeRecord('usage_event', {
        sessionId: sid,
        origin,
        eventType: type,
        usage: data.usage,
      })
    }

    if (type === 'tool/result' && origin !== 'subagent') {
      const sm = data?.meta?.supermax
      if (sm?.kind === 'plan') {
        writeRecord('plan_locked', {
          sessionId: sid,
          taskClass: sm.plan?.task_class,
          requiredEchoes: sm.requiredEchoes,
          lossDimensions: sm.plan?.loss_dimensions?.map((d) => ({ name: d.name, weight: d.weight })) ?? [],
          acceptanceTests: sm.plan?.acceptance_tests?.map((t) => t.id) ?? [],
        })
      } else if (sm?.kind === 'submit' && outDir) {
        const echo = Number(sm.echo ?? pendingSeq)
        const echoDir = join(outDir, 'snapshots', `echo-${String(echo).padStart(2, '0')}`)
        const candidates = latestPending?.candidates ?? expectedFiles
        const copied = copyWorkspaceCandidates(workspaceDir, echoDir, candidates)
        writeRecord('echo_snapshot', {
          sessionId: sid,
          echo,
          requiredEchoes: sm.requiredEchoes,
          weightedScore: sm.weightedScore,
          accepted: sm.accepted,
          verdict: sm.grade?.verdict ?? null,
          passedTests: sm.grade?.passed_test_ids ?? [],
          failedTests: sm.grade?.failed_test_ids ?? [],
          defectsCount: sm.grade?.defects_found?.length ?? 0,
          fixesCount: sm.grade?.required_fixes?.length ?? 0,
          verifierRan: sm.verifier?.ran === true,
          verifierPassed: sm.verifier?.passed ?? null,
          earlyConverged: sm.earlyConverged === true,
          regressedFromBest: sm.regressedFromBest === true,
          snapshotDir: `snapshots/echo-${String(echo).padStart(2, '0')}`,
          copiedFiles: copied,
        })
      }
    }
  })
}

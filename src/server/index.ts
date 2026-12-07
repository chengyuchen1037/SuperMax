/**
 * SuperMax: server half (dsh host plugin, v0.2.0).
 *
 * Core capabilities:
 *   - `/supermax [on|off|status|2|4|8]` command + durable per-session state projection
 *   - Soft iteration preference tiers (`2`, `4`, `8`) synced with composer floating popover
 *   - Highest reasoning-effort override with exact restoration on off
 *   - `supermax:policy` system-prompt section + `supermax:status` per-step context
 *   - `supermax_plan` & `supermax_submit` gate tools with Route B intra-task micro-recursion:
 *       1. Deterministic executable `verifier_command` ratchet run prior to review
 *       2. Ephemeral Best-of-Echo OS-temp snapshotting & anti-regression rollback
 *       3. Independent same-model Reviewer Subagent (`provider: 'spawn'`, `delivery: 'caller'`)
 *   - `agent/turn-stopping` guard that intercepts premature turn completion and
 *     routes user-preference questions through `ask_user_question`
 *   - `/goal` coordination (`ctx.tools.guard` protecting objective & completion)
 */
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import { COMMAND, PACKAGE_NAME, softMaxForTarget, SOURCE_KIND } from '../shared/constants.ts'
import { resolveConfig } from './config.ts'
import { initialCycle, type CycleState } from './cycle.ts'
import { highestEffort, maxSelection, restoreSelection, type Selection } from './effort.ts'
import { evaluateGoalToolGuard } from './goal-guard.ts'
import {
  renderPolicySection,
  renderStatusContext,
  renderSteerContinuation,
  type ActiveGoalInfo,
} from './prompts.ts'
import { cleanupSessionSnapshots } from './snapshots.ts'
import {
  effectiveOn,
  effectiveTargetEchoes,
  parseCommandSpec,
  projectionDefinition,
  targetOn,
  type SuperMaxState,
} from './state.ts'
import { registerSuperMaxTools } from './tools.ts'

export const name = 'supermax'
export const inject = ['agents', 'sessionProjections', 'llm', 'tools', 'systemPrompt']

export function apply(ctx: Dsh.Context, rawConfig?: unknown): void {
  const config = resolveConfig(rawConfig)
  let handle: Dsh.ProjectionHandle<SuperMaxState> | undefined
  let handleReady: Promise<Dsh.ProjectionHandle<SuperMaxState> | undefined> = Promise.resolve(undefined)

  ctx.effect(() => {
    let alive = true
    handleReady = ctx.sessionProjections.register<SuperMaxState>(projectionDefinition(config)).then(
      (h) => {
        if (alive) handle = h
        return alive ? h : undefined
      },
      (e) => {
        ctx.logger.warn('supermax: projection registration failed: %o', e)
        return undefined
      },
    )
    return () => {
      alive = false
      handle = undefined
    }
  }, 'supermax: projection')

  const isSubagent = (agent: Dsh.Agent | undefined): boolean => {
    if (!agent) return false
    try {
      return agent.session.header?.origin === 'subagent'
    } catch {
      return false
    }
  }
  const sessionIdOf = (agent: Dsh.Agent): string => {
    try {
      return String(agent.session.id ?? agent.session.header?.id ?? '')
    } catch {
      return ''
    }
  }
  const stateOf = (session: Dsh.Session): SuperMaxState | undefined => {
    try {
      return handle?.stateOf(session)
    } catch {
      return undefined
    }
  }
  const isOn = (agent: Dsh.Agent): boolean => {
    if (isSubagent(agent)) return false
    const s = stateOf(agent.session)
    return s !== undefined && effectiveOn(s, config.defaultOn)
  }
  const wantsMax = (agent: Dsh.Agent): boolean => {
    if (isSubagent(agent)) return false
    const s = stateOf(agent.session)
    return s !== undefined && targetOn(s, config.defaultOn)
  }
  const targetEchoesOf = (agent: Dsh.Agent): number => {
    const s = stateOf(agent.session)
    return s ? effectiveTargetEchoes(s, config.minEchoes) : config.minEchoes
  }
  const softMaxOf = (agent: Dsh.Agent): number => {
    return softMaxForTarget(targetEchoesOf(agent), config.softMaxEchoes)
  }
  const cycleOf = (agent: Dsh.Agent): CycleState => {
    return stateOf(agent.session)?.cycle ?? initialCycle(targetEchoesOf(agent))
  }
  const shouldAdmitTools = (agent: Dsh.Agent): boolean => {
    if (isSubagent(agent)) return false
    const s = stateOf(agent.session)
    return wantsMax(agent) || s?.entered === true
  }

  async function workspaceDirOf(agent: Dsh.Agent, signal?: AbortSignal): Promise<string> {
    try {
      const wd = ctx.get('workingDirectory')
      if (wd?.ensure) return await wd.ensure(agent, signal)
      if (wd?.get) return wd.get(agent.session)
    } catch {
      /* fallback */
    }
    return process.cwd()
  }

  /** Read active + armed `/goal` view if `goals` service is mounted (never mutates). */
  const activeGoalOf = (agent: Dsh.Agent | undefined): ActiveGoalInfo | null => {
    if (!agent || isSubagent(agent)) return null
    try {
      const g = ctx.get('goals')?.get?.(agent)
      if (!g || g.phase !== 'active' || g.activation !== 'armed') return null
      return {
        id: String(g.id),
        revision: Number(g.revision),
        objective: String(g.objective ?? ''),
        roundsStarted: Number(g.roundsStarted ?? 0),
        maxGoalRounds: Number(g.maxGoalRounds ?? 256),
      }
    } catch {
      return null
    }
  }

  // ---------------------------------------------------------------- effort
  const maxCache = new Map<string, string>()
  async function maxFor(sel: Selection, signal?: AbortSignal): Promise<string | undefined> {
    const key = `${sel.provider}\u0000${sel.model}`
    const cached = maxCache.get(key)
    if (cached !== undefined) return cached
    const info = await ctx.llm.resolveModelInfo(sel.provider, sel.model, signal)
    const max = highestEffort(info?.reasoning?.efforts)
    if (max !== undefined) maxCache.set(key, max)
    return max
  }

  async function maxEffortOf(agent: Dsh.Agent, signal?: AbortSignal): Promise<string | undefined> {
    const cur = agent.model.current()
    return cur ? maxFor(cur, signal) : undefined
  }

  /** Select the highest effort for the agent's current route. Returns the max effort id (or undefined). */
  async function ensureMax(agent: Dsh.Agent, signal?: AbortSignal): Promise<string | undefined> {
    const cur = agent.model.current()
    if (!cur) return undefined
    const max = await maxFor(cur, signal)
    const next = maxSelection(cur, max)
    if (next) agent.model.select(next)
    return max
  }

  function restoreEffort(agent: Dsh.Agent): void {
    const next = restoreSelection(agent.model.current(), stateOf(agent.session)?.restore ?? null)
    if (next) agent.model.select(next)
  }

  // Re-apply max after a user model switch while SuperMax is on + clean up temp snapshots on turn completion.
  ctx.on('session/event', (session: Dsh.Session, event: Dsh.SessionEvent) => {
    if (event?.type === 'turn/end') {
      const kind = event?.data?.reason?.kind
      const s = stateOf(session)
      if (kind === 'aborted' || kind === 'max-tokens' || kind === 'error' || (kind === 'completed' && s?.cycle.accepted)) {
        cleanupSessionSnapshots(String(session.id ?? session.header?.id ?? ''))
      }
      return
    }
    if (event?.type !== 'model/selection') return
    let agent: Dsh.Agent | undefined
    try {
      agent = ctx.agents.get?.(session.id ?? session.header?.id)
    } catch {
      agent = undefined
    }
    if (!agent || !wantsMax(agent)) return
    ensureMax(agent).catch((e) => ctx.logger.warn('supermax: re-apply max effort failed: %o', e))
  })

  // Safety net: keep effort pinned at max across steps while SuperMax is on.
  ctx.on('agent/pre-step', async (payload: { agent: Dsh.Agent; signal?: AbortSignal }, next: () => Promise<unknown>) => {
    const decision = await next()
    const agent = payload.agent
    if (wantsMax(agent)) ensureMax(agent, payload.signal).catch((e) => ctx.logger.warn('supermax: ensure max effort failed: %o', e))
    return decision
  })

  // Serial `agent/created`: await `ensureMax` BEFORE turn 1 starts (covers both defaultOn and resumed sessions).
  ctx.on('agent/created', async (payload: any) => {
    const agent: Dsh.Agent | undefined = payload?.agent ?? payload
    if (!agent?.model || isSubagent(agent)) return
    await handleReady
    if (!wantsMax(agent)) return
    try {
      await ensureMax(agent, payload?.signal)
    } catch (e) {
      ctx.logger.warn('supermax: initial max effort failed: %o', e)
    }
  })

  // ------------------------------------------------ system prompt & context
  ctx.systemPrompt.section({
    name: 'supermax:policy',
    order: 550,
    interpolate: false,
    text: (context: { agent?: Dsh.Agent }) => {
      const agent = context?.agent
      if (!agent || !wantsMax(agent)) return ''
      return renderPolicySection(config, targetEchoesOf(agent), softMaxOf(agent), activeGoalOf(agent))
    },
  })

  ctx.systemPrompt.context?.({
    name: 'supermax:status',
    order: 550,
    interpolate: false,
    text: (context: { agent?: Dsh.Agent }) => {
      const agent = context?.agent
      if (!agent || !wantsMax(agent)) return ''
      return renderStatusContext(cycleOf(agent), config, softMaxOf(agent), activeGoalOf(agent))
    },
  })

  // ------------------------------------------------------- gate tools
  registerSuperMaxTools({
    ctx,
    config,
    isOn: wantsMax,
    shouldAdmitTools,
    cycleOf,
    targetEchoesOf,
    softMaxOf,
    workspaceDirOf,
    sessionIdOf,
    maxEffortOf,
    activeGoalObjectiveOf: (agent) => activeGoalOf(agent)?.objective,
  })

  // --------------------------------------------------- /goal coordination
  ctx.tools.guard((exec: any) => {
    const agent: Dsh.Agent | undefined = exec?.agent
    if (!agent || isSubagent(agent)) return undefined
    const on = wantsMax(agent)
    return evaluateGoalToolGuard(String(exec?.name ?? ''), exec?.arguments, on, on ? cycleOf(agent) : undefined)
  })

  // -------------------------------------------- turn-stopping guard
  ctx.on('agent/turn-stopping', async (payload: { agent: Dsh.Agent; signal?: AbortSignal }) => {
    const { agent, signal } = payload
    if (!agent || signal?.aborted || !isOn(agent)) return

    const cycle = cycleOf(agent)
    // Nothing to gate if no prompt cycle is open or acceptance already passed.
    if (cycle.phase === 'idle' || cycle.accepted) return

    // Safety valve ONLY for pure zero-tool refusal loops (normal tool-using echoes reset emptySteers to 0).
    if (cycle.emptySteers >= config.maxConsecutiveEmptySteers) {
      ctx.logger.warn(
        'supermax: releasing turn after %d consecutive zero-tool steers to prevent an unrecoverable refusal loop',
        cycle.emptySteers,
      )
      return
    }

    const prompt = renderSteerContinuation(cycle, config, softMaxOf(agent), cycle.lastAssistantAskedInProse)
    const summaryLabel =
      cycle.plan === null
        ? 'SuperMax: plan required before delivery'
        : `SuperMax: continue Echo ${cycle.echoes + 1}/${cycle.requiredEchoes}`

    agent.steer(
      createUserMessage({
        content: [{ type: 'text', text: prompt }],
        source: {
          kind: SOURCE_KIND,
          form: 'notice',
          summary: boundContextSummary(summaryLabel),
        },
      }),
    )
  })

  // --------------------------------------------------------------- command
  ctx.inject(['commands'], (c: any) => {
    c.commands.register({
      definitionId: PACKAGE_NAME,
      name: COMMAND,
      description:
        'Toggle SuperMax or select soft iteration preference (2, 4, or 8 echoes) with maximum reasoning effort and multi-echo verifier review.',
      input: { hint: '[on|off|2|4|8|status]' },
      handler: async ({ agent, rawInput }: Dsh.CommandContext): Promise<Dsh.CommandResult> => {
        const spec = parseCommandSpec(rawInput)
        if (spec === undefined) return { kind: 'error', text: 'Usage: /supermax [on|off|2|4|8|status]' }
        if (isSubagent(agent)) return { kind: 'error', text: 'SuperMax is controlled from the top-level session.' }
        const on = isOn(agent)

        if (spec.intent === 'status') {
          const cur = agent.model.current()
          const cyc = cycleOf(agent)
          const target = targetEchoesOf(agent)
          const bestInfo = cyc.bestEcho !== null && cyc.bestScore !== null ? `, best echo ${cyc.bestEcho} (${cyc.bestScore.toFixed(1)}/10)` : ''
          const progress =
            cyc.phase === 'idle'
              ? 'idle'
              : `${cyc.phase}, echo ${cyc.echoes}/${cyc.requiredEchoes}${cyc.lastScore !== null ? `, last score ${cyc.lastScore.toFixed(1)}/10` : ''}${bestInfo}`
          return {
            kind: 'success',
            text: `SuperMax is ${on ? 'on' : 'off'}; soft iteration preference: ~${target} echoes; reasoning effort: ${cur?.reasoningEffort ?? 'model default'}; cycle: ${progress}.`,
          }
        }
        if (spec.intent === 'on') {
          const max = await ensureMax(agent)
          const effectiveTier = spec.tier ?? targetEchoesOf(agent)
          return {
            kind: 'success',
            text: `SuperMax on. Reasoning effort: ${max ?? 'unchanged (this model has no reasoning control)'}; soft iteration preference: ~${effectiveTier} echoes. Expect ~${Math.max(2, effectiveTier)}× token usage.`,
          }
        }
        if (!on) return { kind: 'success', text: 'SuperMax is already off.' }
        cleanupSessionSnapshots(sessionIdOf(agent))
        restoreEffort(agent)
        return { kind: 'success', text: 'SuperMax off. Reasoning effort restored.' }
      },
    })
  })
}

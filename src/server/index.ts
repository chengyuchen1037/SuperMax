/**
 * SuperMax: server half (dsh host plugin).
 *
 * Core capabilities:
 *   - `/supermax [on|off|status]` command + durable per-session state projection
 *   - Highest reasoning-effort override with exact restoration on off
 *   - `supermax:policy` system-prompt section + `supermax:status` per-step context
 *   - `supermax_plan` & `supermax_submit` gate tools backed by an independent
 *     same-model Reviewer Subagent (`provider: 'spawn'`, `delivery: 'caller'`)
 *   - `agent/turn-stopping` guard that intercepts premature turn completion and
 *     routes user-preference questions through `ask_user_question`
 *   - `/goal` coordination (`ctx.tools.guard` protecting objective & completion)
 */
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import { COMMAND, PACKAGE_NAME, SOURCE_KIND } from '../shared/constants.ts'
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
import { effectiveOn, parseIntent, projectionDefinition, targetOn, type SuperMaxState } from './state.ts'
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
  const cycleOf = (agent: Dsh.Agent): CycleState => {
    return stateOf(agent.session)?.cycle ?? initialCycle(config.minEchoes)
  }
  const shouldAdmitTools = (agent: Dsh.Agent): boolean => {
    if (isSubagent(agent)) return false
    const s = stateOf(agent.session)
    return wantsMax(agent) || s?.entered === true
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

  // Re-apply max after a user model switch while SuperMax is on (and not mid `/supermax off`).
  ctx.on('session/event', (session: Dsh.Session, event: Dsh.SessionEvent) => {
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
      return renderPolicySection(config, activeGoalOf(agent))
    },
  })

  ctx.systemPrompt.context?.({
    name: 'supermax:status',
    order: 550,
    interpolate: false,
    text: (context: { agent?: Dsh.Agent }) => {
      const agent = context?.agent
      if (!agent || !wantsMax(agent)) return ''
      return renderStatusContext(cycleOf(agent), config, activeGoalOf(agent))
    },
  })

  // ------------------------------------------------------- gate tools
  registerSuperMaxTools({
    ctx,
    config,
    isOn: wantsMax,
    shouldAdmitTools,
    cycleOf,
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

    const prompt = renderSteerContinuation(cycle, config, cycle.lastAssistantAskedInProse)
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
      description: 'Toggle SuperMax: highest reasoning effort plus an enforced plan → loss → acceptance → multi-echo iteration loop.',
      input: { hint: '[on|off|status]' },
      handler: async ({ agent, rawInput }: Dsh.CommandContext): Promise<Dsh.CommandResult> => {
        const intent = parseIntent(rawInput)
        if (intent === undefined) return { kind: 'error', text: 'Usage: /supermax [on|off|status]' }
        if (isSubagent(agent)) return { kind: 'error', text: 'SuperMax is controlled from the top-level session.' }
        const on = isOn(agent)

        if (intent === 'status') {
          const cur = agent.model.current()
          const cyc = cycleOf(agent)
          const progress =
            cyc.phase === 'idle'
              ? 'idle'
              : `${cyc.phase}, echo ${cyc.echoes}/${cyc.requiredEchoes}${cyc.lastScore !== null ? `, last score ${cyc.lastScore.toFixed(1)}/10` : ''}`
          return {
            kind: 'success',
            text: `SuperMax is ${on ? 'on' : 'off'}; reasoning effort: ${cur?.reasoningEffort ?? 'model default'}; cycle: ${progress}.`,
          }
        }
        if (intent === 'on') {
          const max = await ensureMax(agent)
          return {
            kind: 'success',
            text: `SuperMax on. Reasoning effort: ${max ?? 'unchanged (this model has no reasoning control)'}; minimum echoes: ${config.minEchoes}. Expect at least ${config.tokenMultiplier}× token usage.`,
          }
        }
        if (!on) return { kind: 'success', text: 'SuperMax is already off.' }
        restoreEffort(agent)
        return { kind: 'success', text: 'SuperMax off. Reasoning effort restored.' }
      },
    })
  })
}

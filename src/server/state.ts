/**
 * The `supermax` session projection.
 *
 * Folded ONLY from event types the dsh core already knows (`command/run`,
 * `command/done`, `model/selection`, `request/header`, `user/message`,
 * `assistant/message`, `tool/call`, `tool/result`, `goal/change`, `turn/end`).
 * No custom session event types are ever written, guaranteeing 100% safe
 * session resume & fork.
 */
import { z } from 'zod'
import {
  COMMAND,
  DEFAULTS,
  normalizeEchoTier,
  PROJECTION_KEY,
  SOURCE_KIND,
  type EchoTier,
} from '../shared/constants.ts'
import {
  applyPlanMeta,
  applySubmitMeta,
  cyclePhaseSchema,
  cycleStateSchema,
  initialCycle,
  looksLikeProseQuestion,
  startCycle,
  toolMetaSchema,
  type CycleState,
} from './cycle.ts'
import type { Selection } from './effort.ts'

export type Intent = 'on' | 'off' | 'status'

export interface CommandSpec {
  readonly intent: Intent
  readonly tier: EchoTier | null
}

function parseEchoTierToken(token: string): EchoTier | null {
  if (token === '2') return 2
  if (token === '4') return 4
  if (token === '8') return 8
  return null
}

/**
 * `/supermax` argument grammar:
 *   - `''` | `'on'` -> turn ON (keep current session tier or config default)
 *   - `'2'` | `'4'` | `'8'` | `'on 2|4|8'` | `'tier 2|4|8'` -> turn ON + set soft iteration preference tier
 *   - `'off'` -> turn OFF
 *   - `'status'` -> read-only summary
 */
export function parseCommandSpec(args: string | undefined): CommandSpec | undefined {
  const a = (args ?? '').trim().toLowerCase()
  if (a === '' || a === 'on') return { intent: 'on', tier: null }
  if (a === 'off') return { intent: 'off', tier: null }
  if (a === 'status') return { intent: 'status', tier: null }

  const directTier = parseEchoTierToken(a)
  if (directTier !== null) return { intent: 'on', tier: directTier }

  const parts = a.split(/\s+/)
  if (parts.length === 2 && (parts[0] === 'on' || parts[0] === 'tier')) {
    const t = parseEchoTierToken(parts[1]!)
    if (t !== null) return { intent: 'on', tier: t }
  }
  return undefined
}

export function parseIntent(args: string | undefined): Intent | undefined {
  return parseCommandSpec(args)?.intent
}

const echoTierSchema = z.union([z.literal(2), z.literal(4), z.literal(8)])

const selectionSchema = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string().optional(),
}).strict().nullable()

export const stateSchema = z.object({
  /** Explicit user choice; null = never toggled in this session (config default applies). */
  explicit: z.boolean().nullable(),
  /** True once SuperMax has ever been active in this session (keeps tool declarations stable). */
  entered: z.boolean(),
  /** User-selected soft iteration preference (`2`, `4`, or `8`), or null when using config default. */
  preferredEchoes: echoTierSchema.nullable(),
  /** A `/supermax on|off|2|4|8` command currently executing. */
  running: z
    .object({
      commandId: z.string(),
      wanted: z.boolean(),
      tier: echoTierSchema.nullable(),
      before: selectionSchema,
    })
    .strict()
    .nullable(),
  /** Model selection in effect just before SuperMax turned on; restored on off. */
  restore: selectionSchema,
  /** Mirror of the core modelSelection fold (pending ?? lastUsed). */
  lastUsed: selectionSchema,
  pending: selectionSchema,
  /** Count of SuperMax-injected model-facing messages (continuations, notices). */
  injected: z.number().int().nonnegative(),
  /** Active orchestration cycle state. */
  cycle: cycleStateSchema,
}).strict()

export type SuperMaxState = z.infer<typeof stateSchema>

export const initialState = (opts?: { defaultOn?: boolean; minEchoes?: number }): SuperMaxState => ({
  explicit: null,
  entered: opts?.defaultOn === true,
  preferredEchoes: null,
  running: null,
  restore: null,
  lastUsed: null,
  pending: null,
  injected: 0,
  cycle: initialCycle(opts?.minEchoes ?? DEFAULTS.minEchoes),
})

function toSelection(v: any): Selection | null {
  if (!v || typeof v.provider !== 'string' || typeof v.model !== 'string') return null
  return typeof v.reasoningEffort === 'string'
    ? { provider: v.provider, model: v.model, reasoningEffort: v.reasoningEffort }
    : { provider: v.provider, model: v.model }
}

function same(a: Selection | null, b: Selection | null): boolean {
  return a === b || (!!a && !!b && a.provider === b.provider && a.model === b.model && a.reasoningEffort === b.reasoningEffort)
}

function extractTextBlocks(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .filter((b): b is { type: 'text'; text: string } => !!b && typeof b === 'object' && (b as any).type === 'text' && typeof (b as any).text === 'string')
    .map((b) => b.text)
    .join('\n')
}

/** Current selection exactly as the core AgentModel computes it. */
export function currentSelection(state: SuperMaxState): Selection | null {
  return state.pending ?? state.lastUsed
}

export function effectiveOn(state: SuperMaxState, defaultOn: boolean): boolean {
  return state.explicit ?? defaultOn
}

/** Target state including an in-flight `/supermax on|off|2|4|8` command whose `command/done` has not yet been logged. */
export function targetOn(state: SuperMaxState, defaultOn: boolean): boolean {
  return state.running !== null ? state.running.wanted : effectiveOn(state, defaultOn)
}

/** Effective soft target echoes for this session (`preferredEchoes` override ?? config `minEchoes`). */
export function effectiveTargetEchoes(state: SuperMaxState, configMinEchoes: number): number {
  if (state.running !== null && state.running.tier !== null) return state.running.tier
  return state.preferredEchoes ?? configMinEchoes
}

export interface FoldOptions {
  readonly defaultOn?: boolean
  readonly minEchoes?: number
}

export function applyEvent(
  state: SuperMaxState,
  event: { type: string; data?: any },
  opts: boolean | FoldOptions = false,
): SuperMaxState {
  const defaultOn = typeof opts === 'boolean' ? opts : (opts.defaultOn ?? false)
  const configMinEchoes = typeof opts === 'boolean' ? DEFAULTS.minEchoes : (opts.minEchoes ?? DEFAULTS.minEchoes)
  const activeTarget = effectiveTargetEchoes(state, configMinEchoes)
  const d = event.data

  switch (event.type) {
    case 'command/run': {
      if (!d || d.name !== COMMAND) return state
      const spec = parseCommandSpec(d.args)
      if (!spec || (spec.intent !== 'on' && spec.intent !== 'off')) return state
      return {
        ...state,
        running: {
          commandId: String(d.commandId),
          wanted: spec.intent === 'on',
          tier: spec.tier,
          before: currentSelection(state),
        },
      }
    }
    case 'command/done': {
      const run = state.running
      if (!run || !d || String(d.commandId) !== run.commandId) return state
      if (d.kind !== 'success') return { ...state, running: null }
      const wasOn = effectiveOn(state, defaultOn)
      const restore = run.wanted ? (wasOn ? state.restore : run.before) : null
      const nextPreferred = run.tier !== null ? run.tier : state.preferredEchoes
      const nextTarget = nextPreferred ?? configMinEchoes
      const nextCycle = run.wanted
        ? state.cycle.effectiveClass === 'conversational' && state.cycle.plan !== null
          ? state.cycle
          : { ...state.cycle, requiredEchoes: nextTarget }
        : initialCycle(nextTarget)
      return {
        ...state,
        running: null,
        explicit: run.wanted,
        entered: state.entered || run.wanted,
        preferredEchoes: nextPreferred,
        restore,
        cycle: nextCycle,
      }
    }
    case 'model/selection': {
      const sel = toSelection(d)
      return same(state.pending, sel) ? state : { ...state, pending: sel }
    }
    case 'request/header': {
      const h = d?.header
      if (!h?.config) return state
      const defaulted = h.adapterDefaults?.reasoningEffort === true
      const used = toSelection({ ...h.config, reasoningEffort: defaulted ? undefined : h.config.reasoningEffort })
      const pending = same(state.pending, used) ? null : state.pending
      return same(state.lastUsed, used) && pending === state.pending ? state : { ...state, lastUsed: used, pending }
    }
    case 'user/message': {
      const msg = d?.content ? d : d?.message
      const src = d?.source ?? msg?.source
      const kind = src?.kind
      if (kind === SOURCE_KIND) {
        return {
          ...state,
          injected: state.injected + 1,
          cycle: {
            ...state.cycle,
            emptySteers: state.cycle.emptySteers + 1,
          },
        }
      }
      if (!targetOn(state, defaultOn)) return state
      if (kind === 'user') {
        const text = extractTextBlocks(msg?.content)
        return {
          ...state,
          entered: true,
          cycle: startCycle(text, activeTarget, null),
        }
      }
      if (kind === 'goal' && typeof src?.round === 'number' && src.round > 0) {
        const text = extractTextBlocks(msg?.content)
        return {
          ...state,
          entered: true,
          cycle: startCycle(text, activeTarget, {
            goalId: String(src.goalId ?? ''),
            revision: Number(src.revision ?? 0),
            round: src.round,
          }),
        }
      }
      return state
    }
    case 'assistant/message': {
      if (state.cycle.phase === 'idle') return state
      const content = d?.message?.content ?? d?.content
      const blocks = Array.isArray(content) ? content : []
      const hasToolCall = blocks.some((b: any) => b && b.type === 'tool-call')
      if (hasToolCall) {
        return {
          ...state,
          cycle: { ...state.cycle, emptySteers: 0, lastAssistantAskedInProse: false },
        }
      }
      const text = extractTextBlocks(blocks)
      return {
        ...state,
        cycle: { ...state.cycle, lastAssistantAskedInProse: looksLikeProseQuestion(text) },
      }
    }
    case 'tool/call': {
      if (state.cycle.phase === 'idle' || state.cycle.emptySteers === 0) return state
      return { ...state, cycle: { ...state.cycle, emptySteers: 0 } }
    }
    case 'tool/result': {
      if (d?.error || d?.message?.isError) return state
      const rawMeta = d?.meta && typeof d.meta === 'object' ? (d.meta as any).supermax : undefined
      if (!rawMeta) return state
      const parsed = toolMetaSchema.safeParse(rawMeta)
      if (!parsed.success) return state
      const val = parsed.data
      let nextCycle: CycleState
      if (val.kind === 'plan') {
        const base = state.cycle.phase === 'idle' ? startCycle(val.plan.task_summary, activeTarget) : state.cycle
        nextCycle = applyPlanMeta(base, val.plan, activeTarget)
      } else {
        nextCycle = applySubmitMeta(state.cycle, val)
      }
      return { ...state, entered: true, cycle: nextCycle }
    }
    case 'goal/change': {
      if (!state.cycle.goalRound) return state
      const phase = d?.goal?.phase
      if (!d?.goal || phase === 'complete' || phase === 'paused' || phase === 'blocked') {
        return {
          ...state,
          cycle: { ...state.cycle, phase: 'accepted', accepted: true },
        }
      }
      return state
    }
    case 'turn/end': {
      const reason = d?.reason?.kind
      if (reason === 'aborted' || reason === 'max-tokens' || reason === 'error') {
        return { ...state, cycle: initialCycle(activeTarget) }
      }
      if (reason === 'completed' && state.cycle.accepted) {
        return {
          ...state,
          cycle: {
            ...initialCycle(activeTarget),
            lastScore: state.cycle.lastScore,
          },
        }
      }
      return state
    }
    default:
      return state
  }
}

export const viewSchema = z.object({
  on: z.boolean(),
  pending: z.boolean(),
  tokenMultiplier: z.number(),
  minEchoes: z.number(),
  preferredEchoes: echoTierSchema,
  phase: cyclePhaseSchema,
  echo: z.number(),
  requiredEchoes: z.number(),
  lastScore: z.number().nullable(),
  bestEcho: z.number().nullable(),
  bestScore: z.number().nullable(),
})

export type SuperMaxView = z.infer<typeof viewSchema>

/** Build the projection definition; config values are baked into the client view. */
export function projectionDefinition(opts: { defaultOn: boolean; tokenMultiplier: number; minEchoes: number }) {
  return {
    key: PROJECTION_KEY,
    stateVersion: 3,
    stateSchema,
    init: () => initialState(opts),
    apply: (state: SuperMaxState, event: { type: string; data?: any }) => applyEvent(state, event, opts),
    wire: {
      viewSchema,
      view: (state: SuperMaxState): SuperMaxView => {
        const on = effectiveOn(state, opts.defaultOn)
        const target = effectiveTargetEchoes(state, opts.minEchoes)
        return {
          on,
          pending: state.running !== null && (state.running.wanted !== on || state.running.tier !== null),
          tokenMultiplier: opts.tokenMultiplier,
          minEchoes: target,
          preferredEchoes: state.preferredEchoes ?? normalizeEchoTier(opts.minEchoes),
          phase: state.cycle.phase,
          echo: state.cycle.echoes,
          requiredEchoes: state.cycle.requiredEchoes,
          lastScore: state.cycle.lastScore,
          bestEcho: state.cycle.bestEcho,
          bestScore: state.cycle.bestScore,
        }
      },
    },
  }
}

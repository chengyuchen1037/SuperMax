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
import { COMMAND, DEFAULTS, PROJECTION_KEY, SOURCE_KIND } from '../shared/constants.ts'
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

/** `/supermax` argument grammar: '' | on → on, off → off, status → read-only. Anything else is invalid. */
export function parseIntent(args: string | undefined): Intent | undefined {
  const a = (args ?? '').trim().toLowerCase()
  if (a === '' || a === 'on') return 'on'
  if (a === 'off') return 'off'
  if (a === 'status') return 'status'
  return undefined
}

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
  /** A `/supermax on|off` command currently executing. */
  running: z.object({ commandId: z.string(), wanted: z.boolean(), before: selectionSchema }).strict().nullable(),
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

/** Target state including an in-flight `/supermax on|off` command whose `command/done` has not yet been logged. */
export function targetOn(state: SuperMaxState, defaultOn: boolean): boolean {
  return state.running !== null ? state.running.wanted : effectiveOn(state, defaultOn)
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
  const minEchoes = typeof opts === 'boolean' ? DEFAULTS.minEchoes : (opts.minEchoes ?? DEFAULTS.minEchoes)
  const d = event.data

  switch (event.type) {
    case 'command/run': {
      if (!d || d.name !== COMMAND) return state
      const intent = parseIntent(d.args)
      if (intent !== 'on' && intent !== 'off') return state
      return {
        ...state,
        running: { commandId: String(d.commandId), wanted: intent === 'on', before: currentSelection(state) },
      }
    }
    case 'command/done': {
      const run = state.running
      if (!run || !d || String(d.commandId) !== run.commandId) return state
      if (d.kind !== 'success') return { ...state, running: null }
      const wasOn = effectiveOn(state, defaultOn)
      const restore = run.wanted ? (wasOn ? state.restore : run.before) : null
      return {
        ...state,
        running: null,
        explicit: run.wanted,
        entered: state.entered || run.wanted,
        restore,
        cycle: run.wanted ? state.cycle : initialCycle(minEchoes),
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
          cycle: startCycle(text, minEchoes, null),
        }
      }
      if (kind === 'goal' && typeof src?.round === 'number' && src.round > 0) {
        const text = extractTextBlocks(msg?.content)
        return {
          ...state,
          entered: true,
          cycle: startCycle(text, minEchoes, {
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
        const base = state.cycle.phase === 'idle' ? startCycle(val.plan.task_summary, minEchoes) : state.cycle
        nextCycle = applyPlanMeta(base, val.plan, minEchoes)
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
        return { ...state, cycle: initialCycle(minEchoes) }
      }
      if (reason === 'completed' && state.cycle.accepted) {
        return {
          ...state,
          cycle: {
            ...initialCycle(minEchoes),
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
  phase: cyclePhaseSchema,
  echo: z.number(),
  requiredEchoes: z.number(),
  lastScore: z.number().nullable(),
})

export type SuperMaxView = z.infer<typeof viewSchema>

/** Build the projection definition; config values are baked into the client view. */
export function projectionDefinition(opts: { defaultOn: boolean; tokenMultiplier: number; minEchoes: number }) {
  return {
    key: PROJECTION_KEY,
    stateVersion: 2,
    stateSchema,
    init: () => initialState(opts),
    apply: (state: SuperMaxState, event: { type: string; data?: any }) => applyEvent(state, event, opts),
    wire: {
      viewSchema,
      view: (state: SuperMaxState): SuperMaxView => {
        const on = effectiveOn(state, opts.defaultOn)
        return {
          on,
          pending: state.running !== null && state.running.wanted !== on,
          tokenMultiplier: opts.tokenMultiplier,
          minEchoes: opts.minEchoes,
          phase: state.cycle.phase,
          echo: state.cycle.echoes,
          requiredEchoes: state.cycle.requiredEchoes,
          lastScore: state.cycle.lastScore,
        }
      },
    },
  }
}

/**
 * Pure domain logic for one SuperMax task cycle:
 *   planning (supermax_plan) -> echo 1..N (supermax_submit + reviewer) -> accepted.
 *
 * Every structure here is lossless JSON and zod-validated so it can live inside
 * the durable `supermax` session projection without custom session event types.
 */
import { z } from 'zod'

export const taskClassSchema = z.enum(['task', 'conversational'])
export type TaskClass = z.infer<typeof taskClassSchema>

export const lossDimensionSchema = z.object({
  name: z.string(),
  weight: z.number(),
  rubric: z.string(),
}).strict()
export type LossDimension = z.infer<typeof lossDimensionSchema>

export const acceptanceTestSchema = z.object({
  id: z.string(),
  criterion: z.string(),
  verification_method: z.string(),
}).strict()
export type AcceptanceTest = z.infer<typeof acceptanceTestSchema>

export const planRecordSchema = z.object({
  task_summary: z.string(),
  task_class: taskClassSchema,
  decomposition: z.array(z.string()),
  loss_dimensions: z.array(lossDimensionSchema),
  acceptance_tests: z.array(acceptanceTestSchema),
  echo_workflow: z.string(),
}).strict()
export type PlanRecord = z.infer<typeof planRecordSchema>

export const dimScoreSchema = z.object({
  name: z.string(),
  score: z.number(),
  rationale: z.string(),
}).strict()
export type DimensionScore = z.infer<typeof dimScoreSchema>

export const reviewGradeSchema = z.object({
  dimension_scores: z.array(dimScoreSchema),
  weighted_score: z.number(),
  passed_test_ids: z.array(z.string()),
  failed_test_ids: z.array(z.string()),
  defects_found: z.array(z.string()),
  required_fixes: z.array(z.string()),
  downgrade_justified: z.boolean(),
  verdict: z.enum(['accept', 'revise']),
  needs_user_decision: z.boolean(),
  suggested_questions: z.array(z.string()),
}).strict()
export type ReviewGrade = z.infer<typeof reviewGradeSchema>

export const goalRoundRefSchema = z.object({
  goalId: z.string(),
  revision: z.number(),
  round: z.number(),
}).strict()
export type GoalRoundRef = z.infer<typeof goalRoundRefSchema>

export const cyclePhaseSchema = z.enum(['idle', 'planning', 'echo', 'accepted'])
export type CyclePhase = z.infer<typeof cyclePhaseSchema>

export const cycleStateSchema = z.object({
  phase: cyclePhaseSchema,
  promptSnippet: z.string(),
  goalRound: goalRoundRefSchema.nullable(),
  plan: planRecordSchema.nullable(),
  effectiveClass: taskClassSchema,
  echoes: z.number().int().nonnegative(),
  requiredEchoes: z.number().int().positive(),
  lastScore: z.number().nullable(),
  lastDefects: z.array(z.string()),
  lastFixes: z.array(z.string()),
  lastFailedTests: z.array(z.string()),
  needsUserDecision: z.boolean(),
  suggestedQuestions: z.array(z.string()),
  accepted: z.boolean(),
  /** Consecutive turn-stopping steers with zero tool calls in between. */
  emptySteers: z.number().int().nonnegative(),
  /** Whether the latest assistant step had no tool calls and looked like a prose question. */
  lastAssistantAskedInProse: z.boolean(),
}).strict()
export type CycleState = z.infer<typeof cycleStateSchema>

export function initialCycle(minEchoes = 4): CycleState {
  return {
    phase: 'idle',
    promptSnippet: '',
    goalRound: null,
    plan: null,
    effectiveClass: 'task',
    echoes: 0,
    requiredEchoes: minEchoes,
    lastScore: null,
    lastDefects: [],
    lastFixes: [],
    lastFailedTests: [],
    needsUserDecision: false,
    suggestedQuestions: [],
    accepted: false,
    emptySteers: 0,
    lastAssistantAskedInProse: false,
  }
}

export function startCycle(promptText: string, minEchoes: number, goalRound: GoalRoundRef | null = null): CycleState {
  const trimmed = promptText.replace(/\s+/g, ' ').trim().slice(0, 600)
  return {
    ...initialCycle(minEchoes),
    phase: 'planning',
    promptSnippet: trimmed,
    goalRound,
  }
}

/** Validate and normalize a model-submitted `supermax_plan` call. Throws a descriptive Error on invalid structure. */
export function validatePlanInput(raw: unknown): PlanRecord {
  if (!raw || typeof raw !== 'object') throw new Error('supermax_plan requires an object payload')
  const a = raw as Record<string, unknown>
  const summary = typeof a.task_summary === 'string' ? a.task_summary.trim() : ''
  if (summary.length < 8) throw new Error('supermax_plan: `task_summary` must clearly state the target deliverable (>= 8 chars)')

  const taskClass: TaskClass = a.task_class === 'conversational' ? 'conversational' : 'task'
  if (a.task_class !== 'task' && a.task_class !== 'conversational') {
    throw new Error('supermax_plan: `task_class` must be "task" or "conversational"')
  }

  const decomp = Array.isArray(a.decomposition)
    ? a.decomposition.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
    : []
  const minItems = taskClass === 'task' ? 2 : 1
  if (decomp.length < minItems) {
    throw new Error(`supermax_plan: \`decomposition\` requires at least ${minItems} non-empty step(s) for task_class="${taskClass}"`)
  }

  const rawDims = Array.isArray(a.loss_dimensions) ? a.loss_dimensions : []
  const minDims = taskClass === 'task' ? 3 : 1
  if (rawDims.length < minDims) {
    throw new Error(`supermax_plan: \`loss_dimensions\` requires at least ${minDims} evaluation dimension(s) for task_class="${taskClass}"`)
  }
  const dims: LossDimension[] = rawDims.map((d, idx) => {
    if (!d || typeof d !== 'object') throw new Error(`supermax_plan: loss_dimensions[${idx}] must be an object`)
    const rec = d as Record<string, unknown>
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const rubric = typeof rec.rubric === 'string' ? rec.rubric.trim() : ''
    const weight = typeof rec.weight === 'number' && Number.isFinite(rec.weight) ? rec.weight : NaN
    if (!name || !rubric || !(weight > 0)) {
      throw new Error(`supermax_plan: loss_dimensions[${idx}] needs non-empty name, rubric, and positive weight`)
    }
    return { name, weight, rubric }
  })

  // Normalize weights to sum to 1.0 (rounded to 4 decimals) so downstream math is exact.
  const totalWeight = dims.reduce((acc, d) => acc + d.weight, 0)
  const normalizedDims = dims.map((d) => ({
    ...d,
    weight: Math.round((d.weight / totalWeight) * 10000) / 10000,
  }))

  const rawTests = Array.isArray(a.acceptance_tests) ? a.acceptance_tests : []
  const minTests = taskClass === 'task' ? 3 : 1
  if (rawTests.length < minTests) {
    throw new Error(`supermax_plan: \`acceptance_tests\` requires at least ${minTests} concrete test(s) for task_class="${taskClass}"`)
  }
  const seenIds = new Set<string>()
  const tests: AcceptanceTest[] = rawTests.map((t, idx) => {
    if (!t || typeof t !== 'object') throw new Error(`supermax_plan: acceptance_tests[${idx}] must be an object`)
    const rec = t as Record<string, unknown>
    const id = (typeof rec.id === 'string' && rec.id.trim() !== '' ? rec.id.trim() : `T${idx + 1}`)
    const criterion = typeof rec.criterion === 'string' ? rec.criterion.trim() : ''
    const method = typeof rec.verification_method === 'string' ? rec.verification_method.trim() : ''
    if (!criterion || !method) {
      throw new Error(`supermax_plan: acceptance_tests[${idx}] needs non-empty criterion and verification_method`)
    }
    const uniqueId = seenIds.has(id) ? `${id}-${idx + 1}` : id
    seenIds.add(uniqueId)
    return { id: uniqueId, criterion, verification_method: method }
  })

  const workflow = typeof a.echo_workflow === 'string' ? a.echo_workflow.trim() : ''
  if (workflow.length < 10) {
    throw new Error('supermax_plan: `echo_workflow` must describe the iterative Design -> Execute -> Output -> Evaluate loop')
  }

  return {
    task_summary: summary,
    task_class: taskClass,
    decomposition: decomp,
    loss_dimensions: normalizedDims,
    acceptance_tests: tests,
    echo_workflow: workflow,
  }
}

/** Deterministic weighted score from dimension scores and plan weights (clamped to [0, 10], 2 decimals). */
export function computeWeightedScore(plan: PlanRecord, dimScores: readonly DimensionScore[], fallback = 0): number {
  if (dimScores.length === 0) return Math.max(0, Math.min(10, Math.round(fallback * 100) / 100))
  const byName = new Map<string, number>()
  for (const s of dimScores) {
    byName.set(s.name.trim().toLowerCase(), Math.max(0, Math.min(10, s.score)))
  }
  let weightedSum = 0
  let matchedWeight = 0
  for (const dim of plan.loss_dimensions) {
    const sc = byName.get(dim.name.trim().toLowerCase())
    if (sc !== undefined) {
      weightedSum += sc * dim.weight
      matchedWeight += dim.weight
    }
  }
  if (matchedWeight <= 0) {
    const avg = dimScores.reduce((a, b) => a + Math.max(0, Math.min(10, b.score)), 0) / dimScores.length
    return Math.round(avg * 100) / 100
  }
  return Math.round((weightedSum / matchedWeight) * 100) / 100
}

export interface SubmissionOutcome {
  readonly echo: number
  readonly effectiveClass: TaskClass
  readonly requiredEchoes: number
  readonly weightedScore: number
  readonly allTestsPassed: boolean
  readonly accepted: boolean
  readonly reachedSoftMax: boolean
  readonly reasonsNotAccepted: string[]
}

/** Deterministic gate evaluation for one `supermax_submit` call. */
export function evaluateSubmission(opts: {
  plan: PlanRecord
  previousEchoes: number
  previousEffectiveClass: TaskClass
  grade: ReviewGrade
  minEchoes: number
  softMaxEchoes: number
  passScore: number
  continueBeyondSoftMax?: boolean
}): SubmissionOutcome {
  const echo = opts.previousEchoes + 1
  // Once upgraded to 'task' (or if reviewer rejects conversational downgrade), stay 'task'.
  const effectiveClass: TaskClass =
    opts.previousEffectiveClass === 'task'
      ? 'task'
      : opts.plan.task_class === 'conversational' && opts.grade.downgrade_justified
        ? 'conversational'
        : 'task'
  const requiredEchoes = effectiveClass === 'conversational' ? 1 : opts.minEchoes
  const weightedScore = computeWeightedScore(opts.plan, opts.grade.dimension_scores, opts.grade.weighted_score)

  const passedSet = new Set(opts.grade.passed_test_ids.map((s) => s.trim()))
  const missingTests = opts.plan.acceptance_tests
    .map((t) => t.id)
    .filter((id) => !passedSet.has(id) || opts.grade.failed_test_ids.includes(id))
  const allTestsPassed = opts.grade.failed_test_ids.length === 0 && missingTests.length === 0

  const reasons: string[] = []
  if (opts.plan.task_class === 'conversational' && !opts.grade.downgrade_justified) {
    reasons.push(`Reviewer rejected conversational downgrade; upgraded to full task requiring >= ${opts.minEchoes} echoes.`)
  }
  if (echo < requiredEchoes) {
    reasons.push(`Completed echo ${echo}/${requiredEchoes} (minimum ${requiredEchoes} echoes required before delivery).`)
  }
  if (!allTestsPassed) {
    const failedList = Array.from(new Set([...opts.grade.failed_test_ids, ...missingTests]))
    reasons.push(`Unpassed acceptance test(s): ${failedList.join(', ')}.`)
  }
  if (weightedScore < opts.passScore) {
    reasons.push(`Weighted score ${weightedScore.toFixed(2)}/10 is below threshold ${opts.passScore.toFixed(2)}/10.`)
  }
  if (opts.grade.verdict !== 'accept') {
    reasons.push('Reviewer verdict is "revise" (actionable defects remain).')
  }
  const reachedSoftMax = echo >= opts.softMaxEchoes
  if (reachedSoftMax && opts.continueBeyondSoftMax === true) {
    reasons.push(`Model requested another echo beyond soft suggestion (${opts.softMaxEchoes}).`)
  }

  const accepted = reasons.length === 0
  return {
    echo,
    effectiveClass,
    requiredEchoes,
    weightedScore,
    allTestsPassed,
    accepted,
    reachedSoftMax,
    reasonsNotAccepted: reasons,
  }
}

/** Persistable `meta.supermax` envelope attached to `supermax_plan` and `supermax_submit` tool results. */
export const toolMetaSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('plan'),
    plan: planRecordSchema,
    requiredEchoes: z.number().int().positive(),
  }).strict(),
  z.object({
    kind: z.literal('submit'),
    echo: z.number().int().positive(),
    effectiveClass: taskClassSchema,
    requiredEchoes: z.number().int().positive(),
    weightedScore: z.number(),
    accepted: z.boolean(),
    grade: reviewGradeSchema,
  }).strict(),
])
export type SuperMaxToolMeta = z.infer<typeof toolMetaSchema>

export function applyPlanMeta(cycle: CycleState, plan: PlanRecord, minEchoes: number): CycleState {
  // Never allow a duplicate `supermax_plan` in the same cycle to reset `echoes` or downgrade `'task'`.
  const effectiveClass = cycle.echoes > 0 && cycle.effectiveClass === 'task' ? 'task' : plan.task_class
  const requiredEchoes = effectiveClass === 'conversational' ? 1 : minEchoes
  if (cycle.plan !== null && cycle.echoes > 0) {
    return {
      ...cycle,
      phase: 'echo',
      effectiveClass,
      requiredEchoes,
      emptySteers: 0,
      lastAssistantAskedInProse: false,
    }
  }
  return {
    ...cycle,
    phase: 'echo',
    plan,
    effectiveClass,
    echoes: 0,
    requiredEchoes,
    lastScore: null,
    lastDefects: [],
    lastFixes: [],
    lastFailedTests: [],
    needsUserDecision: false,
    suggestedQuestions: [],
    accepted: false,
    emptySteers: 0,
    lastAssistantAskedInProse: false,
  }
}

export function applySubmitMeta(cycle: CycleState, meta: Extract<SuperMaxToolMeta, { kind: 'submit' }>): CycleState {
  return {
    ...cycle,
    phase: meta.accepted ? 'accepted' : 'echo',
    effectiveClass: meta.effectiveClass,
    echoes: meta.echo,
    requiredEchoes: meta.requiredEchoes,
    lastScore: meta.weightedScore,
    lastDefects: meta.grade.defects_found,
    lastFixes: meta.grade.required_fixes,
    lastFailedTests: meta.grade.failed_test_ids,
    needsUserDecision: meta.grade.needs_user_decision,
    suggestedQuestions: meta.grade.suggested_questions,
    accepted: meta.accepted,
    emptySteers: 0,
    lastAssistantAskedInProse: false,
  }
}

const PROSE_QUESTION_RE =
  /(?:\?|？)\s*$|(?:\bshould\s+i\b|\bwould\s+you\s+like\b|\bshall\s+i\b|\bdo\s+you\s+want\b|\blet\s+me\s+know\s+if\b|是否继续|要不要我|请确认|需要我继续|您看可以吗)/i

/** Detect whether an assistant text block ends by asking the user for confirmation/input in prose. */
export function looksLikeProseQuestion(text: string): boolean {
  const tail = text.trim().slice(-280)
  if (!tail) return false
  return PROSE_QUESTION_RE.test(tail)
}

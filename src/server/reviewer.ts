/**
 * Independent Reviewer Subagent runner.
 *
 * Spawns a clean-context child agent (`provider: 'spawn'`, `delivery: 'caller'`)
 * using the parent's exact model + highest reasoning effort, supplies the host's
 * ground-truth executable verifier report and Echo score history, and validates
 * its structured grade (including `verifier_gaps` for the monotonic verifier ratchet).
 */
import { computeWeightedScore, type EchoHistoryEntry, type PlanRecord, type ReviewGrade } from './cycle.ts'
import { renderReviewerPrompt, type SubmissionArgs } from './prompts.ts'
import type { VerifierReport } from './verifier.ts'

export const REVIEW_OUTPUT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'dimension_scores',
    'weighted_score',
    'passed_test_ids',
    'failed_test_ids',
    'defects_found',
    'required_fixes',
    'verifier_gaps',
    'downgrade_justified',
    'verdict',
    'needs_user_decision',
    'suggested_questions',
  ],
  properties: {
    dimension_scores: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'score', 'rationale'],
        properties: {
          name: { type: 'string' },
          score: { type: 'number' },
          rationale: { type: 'string' },
        },
      },
    },
    weighted_score: { type: 'number' },
    passed_test_ids: { type: 'array', items: { type: 'string' } },
    failed_test_ids: { type: 'array', items: { type: 'string' } },
    defects_found: { type: 'array', items: { type: 'string' } },
    required_fixes: { type: 'array', items: { type: 'string' } },
    verifier_gaps: { type: 'array', items: { type: 'string' } },
    downgrade_justified: { type: 'boolean' },
    verdict: { type: 'string', enum: ['accept', 'revise'] },
    needs_user_decision: { type: 'boolean' },
    suggested_questions: { type: 'array', items: { type: 'string' } },
  },
} as const

function toStringList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1))
    }
    throw new Error('reviewer output contained no valid JSON object')
  }
}

/** Normalize raw reviewer JSON into a strict, lossless `ReviewGrade`. */
export function normalizeReviewGrade(raw: unknown, plan: PlanRecord): ReviewGrade {
  if (!raw || typeof raw !== 'object') throw new Error('reviewer returned non-object grade')
  const r = raw as Record<string, unknown>

  const rawDims = Array.isArray(r.dimension_scores) ? r.dimension_scores : []
  const dimension_scores = rawDims
    .filter((d): d is Record<string, unknown> => !!d && typeof d === 'object')
    .map((d) => ({
      name: typeof d.name === 'string' ? d.name.trim() : 'general',
      score: typeof d.score === 'number' && Number.isFinite(d.score) ? Math.max(0, Math.min(10, d.score)) : 0,
      rationale: typeof d.rationale === 'string' ? d.rationale.trim() : '',
    }))

  const rawWeighted = typeof r.weighted_score === 'number' && Number.isFinite(r.weighted_score) ? r.weighted_score : 0
  const weighted_score = computeWeightedScore(plan, dimension_scores, rawWeighted)

  const passed_test_ids = toStringList(r.passed_test_ids)
  const failed_test_ids = toStringList(r.failed_test_ids)
  const defects_found = toStringList(r.defects_found)
  const required_fixes = toStringList(r.required_fixes)
  const verifier_gaps = toStringList(r.verifier_gaps)
  const downgrade_justified = r.downgrade_justified === true
  const verdict = r.verdict === 'accept' ? 'accept' : 'revise'
  const needs_user_decision = r.needs_user_decision === true
  const suggested_questions = toStringList(r.suggested_questions)

  return {
    dimension_scores,
    weighted_score,
    passed_test_ids,
    failed_test_ids,
    defects_found,
    required_fixes,
    ...(verifier_gaps.length > 0 ? { verifier_gaps } : {}),
    downgrade_justified,
    verdict,
    needs_user_decision,
    suggested_questions,
  }
}

export async function runReviewerSubagent(opts: {
  ctx: Dsh.Context
  agent: Dsh.Agent
  signal?: AbortSignal
  maxEffort?: string
  promptSnippet: string
  plan: PlanRecord
  echoIndex: number
  requiredEchoes: number
  submission: SubmissionArgs
  verifier?: VerifierReport
  echoHistory?: readonly EchoHistoryEntry[]
  bestEcho?: number | null
  bestScore?: number | null
  goalObjective?: string
  reviewerGuidance?: string
}): Promise<ReviewGrade> {
  const subs = opts.ctx.get('subagents')
  if (!subs?.startActivation) {
    throw new Error('SuperMax reviewer requires the `subagents` service, which is not mounted in this profile.')
  }

  const cur = opts.agent.model.current()
  const agentOptions = cur
    ? {
        provider: cur.provider,
        model: cur.model,
        ...(opts.maxEffort ? { reasoningEffort: opts.maxEffort } : cur.reasoningEffort ? { reasoningEffort: cur.reasoningEffort } : {}),
      }
    : undefined

  const promptText = renderReviewerPrompt({
    promptSnippet: opts.promptSnippet,
    plan: opts.plan,
    echoIndex: opts.echoIndex,
    requiredEchoes: opts.requiredEchoes,
    submission: opts.submission,
    verifier: opts.verifier,
    echoHistory: opts.echoHistory,
    bestEcho: opts.bestEcho,
    bestScore: opts.bestScore,
    goalObjective: opts.goalObjective,
    reviewerGuidance: opts.reviewerGuidance,
  })

  const uniqueSuffix = Date.now().toString(36).slice(-5)
  const childName = `smx-rev-e${opts.echoIndex}-${uniqueSuffix}`.slice(0, 32)

  let act: any
  try {
    act = await subs.startActivation({
      provider: 'spawn',
      label: `SuperMax Reviewer (Echo ${opts.echoIndex})`,
      name: childName,
      delivery: 'caller',
      parent: opts.agent,
      signal: opts.signal,
      prompt: [{ type: 'text', text: promptText }],
      outputSchema: REVIEW_OUTPUT_JSON_SCHEMA,
      ...(agentOptions ? { agentOptions } : {}),
    })
    const res = await act.result
    if (res.structured !== undefined) {
      return normalizeReviewGrade(res.structured, opts.plan)
    }
    const combinedText = Array.isArray(res.output)
      ? res.output
          .filter((b: any) => b && b.type === 'text' && typeof b.text === 'string')
          .map((b: any) => b.text)
          .join('\n')
      : ''
    if (combinedText.trim() !== '') {
      return normalizeReviewGrade(extractJsonObject(combinedText), opts.plan)
    }
    throw new Error(`Reviewer subagent finished without structured output (stopReason=${String(res.stopReason)})`)
  } finally {
    try {
      await act?.dispose?.()
    } catch {
      /* ignore cleanup errors */
    }
  }
}

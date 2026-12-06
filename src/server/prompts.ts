/**
 * Prompt templates for SuperMax:
 *   1. System-prompt policy section (`supermax:policy`)
 *   2. Per-step runtime status context (`supermax:status`)
 *   3. Turn-stopping continuation notice
 *   4. Independent reviewer subagent prompt
 */
import { PLAN_TOOL, SUBMIT_TOOL } from '../shared/constants.ts'
import type { SuperMaxConfig } from './config.ts'
import type { CycleState, PlanRecord } from './cycle.ts'

export interface ActiveGoalInfo {
  readonly id: string
  readonly revision: number
  readonly objective: string
  readonly roundsStarted: number
  readonly maxGoalRounds: number
}

export function renderPolicySection(config: SuperMaxConfig, goal: ActiveGoalInfo | null): string {
  const goalBlock = goal
    ? `\n### Active /goal Coordination (Read-Only Objective)
- Active Goal Objective (Round ${goal.roundsStarted}/${goal.maxGoalRounds}): ${JSON.stringify(goal.objective)}
- Treat the current turn as ONE Goal Round that must complete a full SuperMax cycle (\`${PLAN_TOOL}\` -> >= ${config.minEchoes} reviewed echoes via \`${SUBMIT_TOOL}\`).
- NEVER call \`create_goal\`, and NEVER edit, pause, or resume the goal objective.
- Do NOT call \`update_goal(action: "complete")\` until \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\` in this round AND the entire overarching Goal Objective is verified complete. If further Goal Rounds remain after this round's deliverable is accepted, summarize verified progress and end the turn so the next Goal Round can run.`
    : `\n### Autonomous Execution (No /goal Needed)
- Do NOT call \`create_goal\`; SuperMax's own planning + multi-echo review loop manages iterative completion.`

  return `## SuperMax Deep-Delivery Protocol (ACTIVE)

You are operating in **SuperMax mode**. Optimize for **thorough, defect-free delivery** rather than a fast first draft. Think of your workflow like training a model to convergence: decompose the problem, define an explicit multi-dimensional Loss function, define falsifiable Acceptance Tests, and iterate through an Echo loop until Loss is minimized and every test passes.

### Mandatory Workflow
1. **Phase 1 — Deep Planning (\`${PLAN_TOOL}\` ONCE at Start)**:
   - Before producing a final answer, call \`${PLAN_TOOL}\` **once** per task cycle (Loss & Acceptance Tests lock after registration so evaluation stays invariant across echoes):
     - \`task_summary\` & deep \`decomposition\`;
     - \`loss_dimensions\` (weighted dimensions with clear scoring rubrics, e.g. correctness, completeness, edge-case coverage, clarity);
     - \`acceptance_tests\` (concrete test set with explicit verification methods);
     - \`echo_workflow\` ("Design -> Execute -> Output -> Loss Evaluation" plan across iterations);
     - \`task_class\`: MUST be \`"task"\` (minimum **${config.minEchoes} echoes**, soft suggestion **${config.softMaxEchoes} echoes**, no hard cap) for ALL coding, plotting/diagramming, writing, debugging, analysis, and **information queries / factual lookups** (which require multi-source cross-checking and verification). Reserve \`"conversational"\` ONLY for pure greetings or meta-chitchat with zero factual claims; an independent reviewer verifies any downgrade.
2. **Phase 2 — Iterative Echo Loop (>= ${config.minEchoes} Echoes, Gradient-Descent Cadence)**:
   - In **each Echo (1, 2, ..., >= ${config.minEchoes})**, execute the full cycle:
     **(a) Design** the iteration or targeted fixes -> **(b) Execute** (write/update artifacts, run code/queries) -> **(c) Self-Check** (run tests, inspect generated files or visuals, cross-verify facts) -> **(d) Loss Evaluation** via \`${SUBMIT_TOOL}\`.
   - **Echo Pacing**: Treat Echo 1 as a **complete, runnable v1 baseline** — produce v1 promptly in a few focused steps and call \`${SUBMIT_TOOL}\` right away so real Loss feedback guides your optimization, rather than spending dozens of unreviewed steps upfront. In Echoes 2..${config.minEchoes}+, apply targeted refinements driven by \`required_fixes\` and progressively eliminate every subtle flaw.
   - \`${SUBMIT_TOOL}\` runs an independent Reviewer Subagent (same model) that inspects your work and grades every Loss dimension and Acceptance Test.
   - Even after Echo 1 produces a working v1, you are only at Echo 1/${config.minEchoes}: address every item in \`required_fixes\`, actively hunt for subtler flaws, and iterate until \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\` (requires \`echo >= ${config.minEchoes}\`, all acceptance tests passed, weighted score >= ${config.passScore}/10).
   - Around Echo ${config.softMaxEchoes}, assess marginal quality gain vs cost: conclude once acceptance criteria pass, or set \`continue_beyond_soft_max: true\` if another echo still yields substantial improvements.
3. **Phase 3 — No Premature Stops & Blocking User Questions**:
   - NEVER stop after step 1 or an early draft to ask "Should I proceed?" or "Does this look good?" in prose. Make sound engineering decisions and continue through the Echo loop.
   - If you genuinely hit an ambiguous user-preference decision that cannot be decided autonomously, you MUST call \`ask_user_question\` (which blocks inside the current turn and returns the user's answer) — NEVER end the turn to ask a question in plain text.
4. **Phase 4 — Final Delivery**:
   - Present the final user-facing answer ONLY after \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\`.${goalBlock}`
}

export function renderStatusContext(cycle: CycleState, config: SuperMaxConfig, goal: ActiveGoalInfo | null): string {
  if (cycle.phase === 'idle') return ''
  const lines = [
    `[SuperMax Status] phase=${cycle.phase} | echo=${cycle.echoes}/${cycle.requiredEchoes} (soft suggestion ${config.softMaxEchoes}, pass >= ${config.passScore}/10) | accepted=${cycle.accepted}`,
  ]
  if (cycle.lastScore !== null) lines.push(`Last weighted score: ${cycle.lastScore.toFixed(2)}/10`)
  if (cycle.lastFailedTests.length > 0) lines.push(`Pending acceptance tests: ${cycle.lastFailedTests.join(', ')}`)
  if (cycle.lastFixes.length > 0 && !cycle.accepted) {
    lines.push(`Required fixes for next echo: ${cycle.lastFixes.slice(0, 5).join(' | ')}`)
  }
  if (goal) {
    lines.push(`Active /goal round: ${goal.roundsStarted}/${goal.maxGoalRounds} (gate must be ACCEPTED before update_goal complete)`)
  }
  return lines.join('\n')
}

export function renderSteerContinuation(cycle: CycleState, config: SuperMaxConfig, askedInProse: boolean): string {
  const parts: string[] = ['[SuperMax Continuation Guard] Premature turn completion intercepted — the SuperMax acceptance gate has NOT passed yet.']

  if (askedInProse || cycle.needsUserDecision) {
    parts.push(
      'IMPORTANT: Do NOT end your turn to ask the user questions or request confirmation in prose. Resolve technical choices autonomously and continue working; if a genuine user-preference decision is strictly required, call the blocking `ask_user_question` tool right now instead of ending the turn.',
    )
    if (cycle.suggestedQuestions.length > 0) {
      parts.push(`Reviewer-flagged decision point(s): ${cycle.suggestedQuestions.join(' | ')}`)
    }
  }

  if (cycle.plan === null) {
    parts.push(
      `Next action required NOW: Call \`${PLAN_TOOL}\` to decompose the task, define weighted Loss dimensions and falsifiable Acceptance Tests, and design your >= ${config.minEchoes}-echo workflow, then begin Echo 1.`,
    )
  } else if (cycle.echoes < cycle.requiredEchoes) {
    const nextEcho = cycle.echoes + 1
    parts.push(
      `Progress: ${cycle.echoes}/${cycle.requiredEchoes} required echoes completed${cycle.lastScore !== null ? ` (last score ${cycle.lastScore.toFixed(2)}/10)` : ''}.`,
    )
    if (cycle.lastFixes.length > 0) {
      parts.push(`Address these reviewer fixes in Echo ${nextEcho}:\n- ${cycle.lastFixes.join('\n- ')}`)
    }
    parts.push(
      `Next action required NOW: Execute Echo ${nextEcho} (refine/verify the deliverable, inspect artifacts thoroughly) and submit via \`${SUBMIT_TOOL}\`.`,
    )
  } else {
    parts.push(
      `Progress: Echo ${cycle.echoes} completed, but acceptance criteria are not yet met (last score ${cycle.lastScore !== null ? cycle.lastScore.toFixed(2) : 'N/A'}/10, pass threshold ${config.passScore}/10${cycle.lastFailedTests.length > 0 ? `, failed tests: ${cycle.lastFailedTests.join(', ')}` : ''}).`,
    )
    if (cycle.lastFixes.length > 0) {
      parts.push(`Address remaining required fixes:\n- ${cycle.lastFixes.join('\n- ')}`)
    }
    if (cycle.echoes >= config.softMaxEchoes) {
      parts.push(
        `Note: You have reached ${cycle.echoes} echoes (soft suggestion ${config.softMaxEchoes}). Focus on resolving the exact blocking criteria above and call \`${SUBMIT_TOOL}\`, or call \`ask_user_question\` if an irreducible user trade-off blocks acceptance.`,
      )
    } else {
      parts.push(`Next action required NOW: Execute Echo ${cycle.echoes + 1} to resolve the items above and call \`${SUBMIT_TOOL}\`.`)
    }
  }

  return parts.join('\n\n')
}

export interface SubmissionArgs {
  readonly echo?: number
  readonly design_and_changes: string
  readonly deliverable_summary: string
  readonly artifact_paths?: readonly string[]
  readonly self_check: string
}

export function renderReviewerPrompt(opts: {
  promptSnippet: string
  plan: PlanRecord
  echoIndex: number
  requiredEchoes: number
  submission: SubmissionArgs
  goalObjective?: string
}): string {
  const { plan, submission, echoIndex, requiredEchoes } = opts
  const dims = plan.loss_dimensions
    .map((d, i) => `  ${i + 1}. "${d.name}" (weight ${d.weight}): ${d.rubric}`)
    .join('\n')
  const tests = plan.acceptance_tests
    .map((t) => `  - [${t.id}] ${t.criterion} (verify via: ${t.verification_method})`)
    .join('\n')
  const artifacts = submission.artifact_paths && submission.artifact_paths.length > 0
    ? submission.artifact_paths.join(', ')
    : '(none listed)'

  return `You are the **Independent SuperMax Quality Reviewer** evaluating **Echo ${echoIndex}** (minimum required echoes: ${requiredEchoes}).

## Rules of Engagement (STRICT ANTI-LENIENCY)
1. **Read-Only, Focused Inspection**: You MAY use read-only tools (read files/images, search, run quick non-destructive check commands) in **1–3 concise steps** to directly inspect the workspace artifacts listed below, then immediately output your JSON grade. **NEVER modify, create, or delete workspace files.**
2. **Inspect Actual Artifacts**: When \`artifact_paths\` are provided (especially images/charts/code/reports), inspect them directly rather than trusting \`deliverable_summary\`! For visual outputs, check for overlapping text, clipped labels, poor contrast, missing legends/units, or awkward layout. For information queries, check factual precision, completeness, and cross-verification.
3. **Calibrated Scoring (0–10)**:
   - \`10.0\` means genuinely publication/production-grade with zero detectable flaws.
   - An initial draft (Echo 1–2) almost NEVER exceeds \`7.5\` unless truly trivial.
   - Score EVERY Loss dimension listed in the plan using its exact \`name\`.
4. **Actionable Critique**:
   - Whenever \`echoIndex < ${requiredEchoes}\` OR \`weighted_score < 9.0\` OR any test fails, identify concrete flaws in \`defects_found\` and provide specific, actionable improvements in \`required_fixes\` (at least 2 concrete improvements unless nothing meaningful can be improved).
   - Set \`verdict: "accept"\` ONLY when ALL \`acceptance_tests\` truly pass AND quality warrants final delivery; otherwise set \`verdict: "revise"\`.
5. **Task-Class Audit (\`downgrade_justified\`)**:
   - The author classified this request as \`task_class: "${plan.task_class}"\`.
   - Set \`downgrade_justified: true\` ONLY if the user prompt is pure chitchat/greeting/meta-talk requiring zero factual lookup, zero calculation, zero code/artifact work. For ANY information query, fact-checking, analysis, coding, writing, or plotting, you MUST set \`downgrade_justified: false\`.
6. **User Decisions**:
   - Set \`needs_user_decision: true\` ONLY if progress is genuinely blocked by an ambiguous user preference that cannot be resolved technically. Otherwise \`false\` and \`suggested_questions: []\`.

## Context Under Review
- User Request Snippet: ${JSON.stringify(opts.promptSnippet)}
${opts.goalObjective ? `- Overarching Goal Objective: ${JSON.stringify(opts.goalObjective)}\n` : ''}- Planned Deliverable Summary: ${plan.task_summary}
- Decomposition: ${plan.decomposition.join(' -> ')}

### Loss Dimensions (score each by exact name)
${dims}

### Acceptance Tests (classify EVERY id into passed_test_ids or failed_test_ids)
${tests}

### Echo ${echoIndex} Submission
- Artifact Paths to Inspect: ${artifacts}
- Design & Changes in Echo ${echoIndex}:
${submission.design_and_changes}

- Deliverable Summary / Output:
${submission.deliverable_summary}

- Author's Self-Check:
${submission.self_check}

Return ONLY the structured JSON matching the output schema.`
}

/**
 * Prompt templates for SuperMax (v0.2.0 Harness-RSI Protocol):
 *   1. System-prompt policy section (`supermax:policy`)
 *   2. Per-step runtime status context (`supermax:status`)
 *   3. Turn-stopping continuation notice
 *   4. Independent reviewer subagent prompt (with ground-truth verifier & trajectory context)
 */
import { PLAN_TOOL, SUBMIT_TOOL } from '../shared/constants.ts'
import type { SuperMaxConfig } from './config.ts'
import type { CycleState, EchoHistoryEntry, PlanRecord } from './cycle.ts'
import type { VerifierReport } from './verifier.ts'

export interface ActiveGoalInfo {
  readonly id: string
  readonly revision: number
  readonly objective: string
  readonly roundsStarted: number
  readonly maxGoalRounds: number
}

export function renderPolicySection(
  config: SuperMaxConfig,
  targetEchoes: number,
  softMaxEchoes: number,
  goal: ActiveGoalInfo | null,
): string {
  const goalBlock = goal
    ? `\n### Active /goal Coordination (Read-Only Objective)
- Active Goal Objective (Round ${goal.roundsStarted}/${goal.maxGoalRounds}): ${JSON.stringify(goal.objective)}
- Treat the current turn as ONE Goal Round that must complete a full SuperMax cycle (\`${PLAN_TOOL}\` -> reviewed echoes targeting ${targetEchoes} iterations via \`${SUBMIT_TOOL}\`).
- NEVER call \`create_goal\`, and NEVER edit, pause, or resume the goal objective.
- Do NOT call \`update_goal(action: "complete")\` until \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\` in this round AND the entire overarching Goal Objective is verified complete. If further Goal Rounds remain after this round's deliverable is accepted, summarize verified progress and end the turn so the next Goal Round can run.`
    : `\n### Autonomous Execution (No /goal Needed)
- Do NOT call \`create_goal\`; SuperMax's own planning + multi-echo review loop manages iterative completion.`

  return `## SuperMax Deep-Delivery & Intra-Task Micro-Recursion Protocol (ACTIVE)

You are operating in **SuperMax mode** (active soft iteration preference: **${targetEchoes} echoes**, soft upper prompt: **${softMaxEchoes} echoes**, pass threshold: **>= ${config.passScore}/10**). Optimize for **thorough, defect-free, deterministically verified delivery** rather than a fast first draft.

### Mandatory Workflow
1. **Phase 1 — Deep Planning (\`${PLAN_TOOL}\` ONCE at Start)**:
   - Before producing a final answer, call \`${PLAN_TOOL}\` **once** per task cycle (Loss & Acceptance Tests lock after registration so evaluation stays invariant across echoes):
     - \`task_summary\` & deep \`decomposition\`;
     - \`loss_dimensions\` (weighted dimensions with clear scoring rubrics, e.g. hard-constraint correctness, optimality/completeness, edge-case robustness, clarity);
     - \`acceptance_tests\` (concrete, falsifiable test set with explicit programmatic or empirical \`verification_method\` for each \`T1..Tk\`);
     - \`echo_workflow\` ("Design -> Execute -> Synthesize/Expand Verifier -> Evaluate" plan across iterations);
     - \`task_class\`: MUST be \`"task"\` for ALL coding, calculation/optimization, plotting/diagramming, constrained writing, debugging, analysis, and **information queries / factual lookups**. Reserve \`"conversational"\` ONLY for pure greetings or meta-chitchat with zero factual claims; an independent reviewer audits any downgrade.
2. **Phase 2 — Dual-Track Echo Loop & Monotonic Verifier Ratchet (Targeting ~${targetEchoes} Echoes)**:
   - In **each Echo (1, 2, ...)**, co-evolve **both** your deliverable AND a deterministic verification guardrail:
     **(a) Design & Execute**: Build a complete, runnable v1 baseline promptly in Echo 1 (within 2–4 concise tool steps — do NOT over-iterate in bash before your first review; submit Echo 1 promptly so independent multi-echo review can guide targeted optimization across Echoes 2..N).
     **(b) Synthesize & Expand Executable Verifier (\`verifier_command\`)**: Whenever the task involves code, JSON/schemas, math/optimization, exact counts/constraints, or file outputs, pass a self-contained, non-destructive shell command in \`verifier_command\` when calling \`${SUBMIT_TOOL}\` (e.g. \`python3 -c "..."\` or \`node -e "..."\` or a project test runner — NEVER leave untracked scratch files behind in the workspace).
     **(c) Monotonic Ratchet Rule**: In Echo 2..N, add every newly discovered edge case, audit invariant, and \`verifier_gaps\` item from the Reviewer into your \`verifier_command\` assertions (**add-only, never weaken prior assertions**) so earlier passing constraints can never silently regress!
     **(d) Independent Grading & Best-of-Echo Guard**: \`${SUBMIT_TOOL}\` runs your \`verifier_command\` first as a hard deterministic gate, snapshots the highest-scoring verified workspace state, and spawns a clean-context Reviewer Subagent (same model, max effort) to grade every Loss dimension, Acceptance Test, and verifier gap.
   - **Soft Preference Semantics (${targetEchoes} Echoes)**:
     - Aim for **${targetEchoes}** progressively deeper echoes: Echo 1 establishes v1 + baseline verifier; subsequent echoes eliminate subtle bugs, tighten global optimality (e.g. searching the full feasible space programmatically rather than guessing greedily!), and harden edge cases.
     - If \`${SUBMIT_TOOL}\` flags \`REGRESSION_DETECTED\` relative to an earlier \`Best Echo\`, either pass \`restore_best_snapshot: true\` or immediately revert the breaking edit and apply a surgical fix instead of compounding errors.
     - Iterate until \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\`. Around Echo ${softMaxEchoes}, assess marginal quality gain vs cost, or set \`continue_beyond_soft_max: true\` if another echo still yields substantial improvements.
3. **Phase 3 — No Premature Stops & Blocking User Questions**:
   - NEVER stop after step 1 or an early draft to ask "Should I proceed?" or "Does this look good?" in prose. Resolve engineering choices autonomously and continue through the Echo loop.
   - If you genuinely hit an ambiguous user-preference decision that cannot be decided technically, you MUST call \`ask_user_question\` (blocking inside the current turn) — NEVER end the turn to ask a question in plain text.
4. **Phase 4 — Final Delivery**:
   - Present the final user-facing answer ONLY after \`${SUBMIT_TOOL}\` returns \`GATE: ACCEPTED\`.${goalBlock}${config.policyGuidance ? `\n\n### Evolved Harness Policy Guidance\n${config.policyGuidance}` : ''}`
}

export function renderStatusContext(
  cycle: CycleState,
  config: SuperMaxConfig,
  softMaxEchoes: number,
  goal: ActiveGoalInfo | null,
): string {
  if (cycle.phase === 'idle') return ''
  const bestTag =
    cycle.bestEcho !== null && cycle.bestScore !== null
      ? ` | best=Echo ${cycle.bestEcho} (${cycle.bestScore.toFixed(2)}/10${cycle.bestAllPassed ? ', hard-verified' : ''})`
      : ''
  const lines = [
    `[SuperMax Status] phase=${cycle.phase} | echo=${cycle.echoes}/${cycle.requiredEchoes} (soft preference ${cycle.requiredEchoes}, soft upper ${softMaxEchoes}, pass >= ${config.passScore}/10)${bestTag} | accepted=${cycle.accepted}`,
  ]
  if (cycle.lastScore !== null) lines.push(`Last weighted score: ${cycle.lastScore.toFixed(2)}/10`)
  if (cycle.lastVerifier.ran) {
    lines.push(
      `Last executable verifier: ${cycle.lastVerifier.passed ? 'PASSED (exit 0)' : `FAILED (exit ${cycle.lastVerifier.exitCode})`}`,
    )
  }
  if (cycle.regressedFromBest && cycle.bestEcho !== null) {
    lines.push(
      `ALERT: Latest echo regressed below Echo ${cycle.bestEcho}; recover or pass \`restore_best_snapshot: true\` on next submit.`,
    )
  }
  if (cycle.lastFailedTests.length > 0) lines.push(`Pending acceptance tests: ${cycle.lastFailedTests.join(', ')}`)
  if (cycle.lastFixes.length > 0 && !cycle.accepted) {
    lines.push(`Required fixes for next echo: ${cycle.lastFixes.slice(0, 5).join(' | ')}`)
  }
  if (cycle.lastVerifierGaps.length > 0 && !cycle.accepted) {
    lines.push(`Verifier ratchet gaps to add in next echo: ${cycle.lastVerifierGaps.slice(0, 3).join(' | ')}`)
  }
  if (goal) {
    lines.push(`Active /goal round: ${goal.roundsStarted}/${goal.maxGoalRounds} (gate must be ACCEPTED before update_goal complete)`)
  }
  return lines.join('\n')
}

export function renderSteerContinuation(
  cycle: CycleState,
  config: SuperMaxConfig,
  softMaxEchoes: number,
  askedInProse: boolean,
): string {
  const parts: string[] = [
    '[SuperMax Continuation Guard] Premature turn completion intercepted — the SuperMax acceptance gate has NOT passed yet.',
  ]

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
      `Next action required NOW: Call \`${PLAN_TOOL}\` to decompose the task, define weighted Loss dimensions and falsifiable Acceptance Tests, and design your ~${cycle.requiredEchoes}-echo dual-track workflow, then begin Echo 1.`,
    )
  } else if (cycle.echoes < cycle.requiredEchoes) {
    const nextEcho = cycle.echoes + 1
    parts.push(
      `Progress: ${cycle.echoes}/${cycle.requiredEchoes} target echoes completed${cycle.lastScore !== null ? ` (last score ${cycle.lastScore.toFixed(2)}/10)` : ''}${cycle.bestEcho !== null && cycle.bestScore !== null ? ` | best so far: Echo ${cycle.bestEcho} (${cycle.bestScore.toFixed(2)}/10)` : ''}.`,
    )
    if (cycle.regressedFromBest && cycle.bestEcho !== null) {
      parts.push(
        `REGRESSION WARNING: Echo ${cycle.echoes} degraded relative to Echo ${cycle.bestEcho}. Revert the breaking change (or use \`restore_best_snapshot: true\`) before applying targeted fixes.`,
      )
    }
    if (cycle.lastFixes.length > 0) {
      parts.push(`Address these reviewer fixes in Echo ${nextEcho}:\n- ${cycle.lastFixes.join('\n- ')}`)
    }
    if (cycle.lastVerifierGaps.length > 0) {
      parts.push(`Expand your \`verifier_command\` assertions to cover:\n- ${cycle.lastVerifierGaps.join('\n- ')}`)
    }
    parts.push(
      `Next action required NOW: Execute Echo ${nextEcho} (refine the deliverable, strengthen your deterministic \`verifier_command\`, inspect outputs thoroughly) and submit via \`${SUBMIT_TOOL}\`.`,
    )
  } else {
    parts.push(
      `Progress: Echo ${cycle.echoes} completed, but acceptance criteria are not yet met (last score ${cycle.lastScore !== null ? cycle.lastScore.toFixed(2) : 'N/A'}/10, pass threshold ${config.passScore}/10${cycle.lastFailedTests.length > 0 ? `, failed tests: ${cycle.lastFailedTests.join(', ')}` : ''}${cycle.lastVerifier.ran && !cycle.lastVerifier.passed ? `, verifier failed (exit ${cycle.lastVerifier.exitCode})` : ''}).`,
    )
    if (cycle.regressedFromBest && cycle.bestEcho !== null) {
      parts.push(
        `REGRESSION WARNING: Quality dropped below Echo ${cycle.bestEcho} (${cycle.bestScore?.toFixed(2)}/10). Recover the verified baseline and fix only the blocking defect.`,
      )
    }
    if (cycle.lastFixes.length > 0) {
      parts.push(`Address remaining required fixes:\n- ${cycle.lastFixes.join('\n- ')}`)
    }
    if (cycle.echoes >= softMaxEchoes) {
      parts.push(
        `Note: You have reached ${cycle.echoes} echoes (soft upper prompt ${softMaxEchoes}). Focus strictly on resolving the exact blocking criteria above and call \`${SUBMIT_TOOL}\`, or call \`ask_user_question\` if an irreducible user trade-off blocks acceptance.`,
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
  readonly verifier_command?: string
  readonly self_check: string
}

export function renderReviewerPrompt(opts: {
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
}): string {
  const { plan, submission, echoIndex, requiredEchoes, verifier } = opts
  const dims = plan.loss_dimensions
    .map((d, i) => `  ${i + 1}. "${d.name}" (weight ${d.weight}): ${d.rubric}`)
    .join('\n')
  const tests = plan.acceptance_tests
    .map((t) => `  - [${t.id}] ${t.criterion} (verify via: ${t.verification_method})`)
    .join('\n')
  const artifacts =
    submission.artifact_paths && submission.artifact_paths.length > 0
      ? submission.artifact_paths.join(', ')
      : '(none listed)'

  const historyBlock =
    opts.echoHistory && opts.echoHistory.length > 0
      ? opts.echoHistory
          .map(
            (h) =>
              `  - Echo ${h.echo}: score=${h.weightedScore.toFixed(2)}/10, tests=${h.allTestsPassed ? 'ALL_PASS' : `FAIL(${h.failedTestIds.join(',')})`}, verifier=${h.verifierRan ? (h.verifierPassed ? 'PASS' : 'FAIL') : 'NONE'}`,
          )
          .join('\n') +
        (opts.bestEcho !== null && opts.bestEcho !== undefined && opts.bestScore !== null && opts.bestScore !== undefined
          ? `\n  - Best Checkpoint So Far: Echo ${opts.bestEcho} (${opts.bestScore.toFixed(2)}/10)`
          : '')
      : '  (Echo 1 — initial baseline submission)'

  const verifierBlock =
    verifier && verifier.ran
      ? [
          `- Command Executed by Host: \`${verifier.command}\``,
          `- Exit Code: ${verifier.exitCode} (${verifier.passed ? 'PASSED' : 'FAILED'}) in ${verifier.durationMs}ms`,
          `- Output Snippet:\n\`\`\`\n${verifier.outputSnippet || '(empty output)'}\n\`\`\``,
        ].join('\n')
      : '- No deterministic `verifier_command` was supplied by the author in this submission.'

  return `You are the **Independent SuperMax Quality & Verifier Reviewer** evaluating **Echo ${echoIndex}** (soft iteration target: ${requiredEchoes}).

## Rules of Engagement (CALIBRATED ANTI-LENIENCY & ANTI-REGRESSION)
1. **Read-Only, Empirical Verification (1–3 Concise Steps)**:
   - Complete your inspection in **at most 1–3 concise read-only tool calls** (e.g., read the deliverable + run ONE consolidated non-destructive verification script in \`python3 -c\` or \`node -e\`), then immediately return your structured JSON grade. **NEVER modify, create, or delete workspace files.**
   - Do NOT rubber-stamp claims in \`deliverable_summary\` or \`self_check\`: verify exact numbers, constraint satisfaction, global optimality (can a better feasible objective exist?), character/word/sentence counts, edge cases (e.g. DST transitions, cycle rollbacks, boundary inputs), and visual layout yourself!
2. **Audit Both the Deliverable AND the Author's Verifier (\`verifier_gaps\`)**:
   - Inspect the **Host Executable Verifier Report** below. If the author omitted \`verifier_command\` on a coding, math/optimization, JSON, or constrained-text task, or if their verifier only checks happy-path examples while missing coupled constraints, global optimality checks, or adversarial edge cases, list the concrete missing assertions in \`verifier_gaps\` so the author adds them into their monotonic verifier ratchet next echo!
   - If the host verifier FAILED (non-zero exit), you MUST mark the corresponding test IDs in \`failed_test_ids\` and set \`verdict: "revise"\`.
3. **Calibrated Scoring (0–10, Zero Grade Inflation)**:
   - \`9.5–10.0\`: Proven global optimum / production-grade perfection, backed by exhaustive deterministic verification with zero edge-case or verifier gaps.
   - \`8.0–9.2\`: All hard constraints and acceptance tests genuinely pass, with minor room for polish.
   - \`<= 7.5\`: Any hard constraint, arithmetic audit, schema rule, or boundary case is unverified, suboptimal, or failing. Echo 1 initial drafts rarely exceed \`7.5\` unless demonstrably exhaustive.
   - Score EVERY Loss dimension listed in the plan using its exact \`name\`.
4. **Constructive Critique Without Destructive Busywork**:
   - When defects, optimality gaps, or \`verifier_gaps\` exist, report concrete flaws in \`defects_found\` and specific, surgical fixes in \`required_fixes\`.
   - **Anti-Regression Rule**: Once a deliverable genuinely passes ALL hard invariants + exhaustive deterministic verification at \`>= 9.3/10\` with zero defects and zero verifier gaps, do NOT invent risky architectural rewrites just to manufacture edits — set \`defects_found: []\`, \`required_fixes: []\`, \`verifier_gaps: []\`, and \`verdict: "accept"\`.
5. **Task-Class Audit (\`downgrade_justified\`)**:
   - The author classified this request as \`task_class: "${plan.task_class}"\`.
   - Set \`downgrade_justified: true\` ONLY if the user prompt is pure chitchat/greeting requiring zero factual lookup, zero calculation, zero code/artifact work. Otherwise set \`downgrade_justified: false\`.
6. **User Decisions**:
   - Set \`needs_user_decision: true\` ONLY if progress is genuinely blocked by an ambiguous user preference that cannot be resolved technically. Otherwise \`false\` and \`suggested_questions: []\`.

## Context Under Review
- User Request Snippet: ${JSON.stringify(opts.promptSnippet)}
${opts.goalObjective ? `- Overarching Goal Objective: ${JSON.stringify(opts.goalObjective)}\n` : ''}- Planned Deliverable Summary: ${plan.task_summary}
- Decomposition: ${plan.decomposition.join(' -> ')}

### Prior Echo Trajectory
${historyBlock}

### Loss Dimensions (score each by exact name)
${dims}

### Acceptance Tests (classify EVERY id into passed_test_ids or failed_test_ids)
${tests}

### Host Executable Verifier Report (Ground-Truth Pre-Review Check)
${verifierBlock}

### Echo ${echoIndex} Submission
- Artifact Paths to Inspect: ${artifacts}
- Design & Changes in Echo ${echoIndex}:
${submission.design_and_changes}

- Deliverable Summary / Output:
${submission.deliverable_summary}

- Author's Self-Check:
${submission.self_check}${opts.reviewerGuidance ? `\n\n## Evolved Reviewer Calibration Guidance\n${opts.reviewerGuidance}` : ''}

Return ONLY the structured JSON matching the output schema.`
}

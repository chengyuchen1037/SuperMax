/**
 * Model-facing SuperMax gate tools (v0.2.0 Route B Micro-Recursion):
 *   - `supermax_plan`: registers task decomposition, Loss dimensions, acceptance tests, and echo workflow
 *   - `supermax_submit`: executes optional deterministic `verifier_command`, manages Best-of-Echo
 *     workspace snapshots (`restore_best_snapshot`), runs independent subagent grading, and evaluates
 *     the soft-preference acceptance gate.
 *
 * Both attach `meta: { supermax: ... }` via `output.presentationMeta` so the
 * `supermax` session projection reconstructs cycle state across resume & fork
 * using only core-known `tool/result` events.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { PLAN_TOOL, SUBMIT_TOOL } from '../shared/constants.ts'
import type { SuperMaxConfig } from './config.ts'
import {
  evaluateSubmission,
  validatePlanInput,
  type CycleState,
  type SuperMaxToolMeta,
} from './cycle.ts'
import { runReviewerSubagent } from './reviewer.ts'
import { captureBestEchoSnapshot, restoreBestEchoSnapshot } from './snapshots.ts'
import { runExecutableVerifier } from './verifier.ts'

export interface SuperMaxToolsDeps {
  readonly ctx: Dsh.Context
  readonly config: SuperMaxConfig
  readonly isOn: (agent: Dsh.Agent) => boolean
  readonly shouldAdmitTools: (agent: Dsh.Agent) => boolean
  readonly cycleOf: (agent: Dsh.Agent) => CycleState
  readonly targetEchoesOf: (agent: Dsh.Agent) => number
  readonly softMaxOf: (agent: Dsh.Agent) => number
  readonly workspaceDirOf: (agent: Dsh.Agent, signal?: AbortSignal) => Promise<string>
  readonly sessionIdOf: (agent: Dsh.Agent) => string
  readonly maxEffortOf: (agent: Dsh.Agent, signal?: AbortSignal) => Promise<string | undefined>
  readonly activeGoalObjectiveOf: (agent: Dsh.Agent) => string | undefined
}

export function registerSuperMaxTools(deps: SuperMaxToolsDeps): void {
  const { ctx, config } = deps

  ctx.tools.register(
    defineTool({
      name: PLAN_TOOL,
      description:
        'SuperMax Phase 1 (mandatory before delivering): register deep task decomposition, weighted Loss dimensions, falsifiable Acceptance Tests, and your dual-track multi-echo workflow.',
      parameters: {
        task_summary: {
          type: 'string',
          required: true,
          description: 'Concise statement of what a complete, defect-free delivery requires.',
        },
        task_class: {
          type: 'string',
          required: true,
          enum: ['task', 'conversational'],
          description:
            'Use "task" for ALL coding, math/optimization, plotting, writing, analysis, and information queries / fact lookups. Use "conversational" ONLY for pure greetings/meta-chitchat with zero factual claims.',
        },
        decomposition: {
          type: 'array',
          required: true,
          description: 'Ordered sub-problems / stages (>= 2 items for task).',
          items: { type: 'string' },
        },
        loss_dimensions: {
          type: 'array',
          required: true,
          description: 'Multi-dimensional Loss definition (>= 3 dimensions for task; weights are auto-normalized).',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              name: { type: 'string', required: true, description: 'Dimension name, e.g. "Constraint & Optimality"' },
              weight: { type: 'number', required: true, description: 'Positive relative weight, e.g. 0.4' },
              rubric: { type: 'string', required: true, description: 'What 10/10 vs defects look like' },
            },
          },
        },
        acceptance_tests: {
          type: 'array',
          required: true,
          description: 'Concrete test cases (>= 3 for task) that must all pass before delivery.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', required: true, description: 'Short test ID, e.g. "T1"' },
              criterion: { type: 'string', required: true, description: 'Falsifiable pass criterion' },
              verification_method: {
                type: 'string',
                required: true,
                description: 'Deterministic verification command/assertion or visual/empirical check',
              },
            },
          },
        },
        echo_workflow: {
          type: 'string',
          required: true,
          description:
            'How each Echo ("Design -> Execute -> Synthesize/Expand Verifier -> Loss Evaluation") progressively reduces Loss.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', const: 'plan', required: true },
            plan: { type: 'json', required: true },
            requiredEchoes: { type: 'integer', required: true },
          },
        },
        presentationMeta: (_args: unknown, value: SuperMaxToolMeta) => ({ supermax: value }),
        render: (_args: unknown, value: Extract<SuperMaxToolMeta, { kind: 'plan' }>) => {
          const dims = value.plan.loss_dimensions.map((d) => `${d.name} (${Math.round(d.weight * 100)}%)`).join(', ')
          const tests = value.plan.acceptance_tests.map((t) => t.id).join(', ')
          return [
            {
              type: 'text',
              text: [
                `SuperMax Plan registered.`,
                `- Class: ${value.plan.task_class} (soft iteration target: ${value.requiredEchoes} echoes, pass >= ${config.passScore}/10)`,
                `- Loss dimensions: ${dims}`,
                `- Acceptance tests: ${tests}`,
                `Proceed immediately to Echo 1: produce a complete v1 deliverable AND synthesize a deterministic \`verifier_command\`, then call \`${SUBMIT_TOOL}\`. Do NOT stop to ask the user for confirmation.`,
              ].join('\n'),
            },
          ]
        },
      },
      execute: async (args: unknown, exec: any): Promise<SuperMaxToolMeta> => {
        const agent: Dsh.Agent | undefined = exec?.agent
        if (!agent || !deps.isOn(agent)) {
          throw new Error('SuperMax is not active on this session.')
        }
        const cycle = deps.cycleOf(agent)
        if (cycle.plan !== null && !cycle.accepted) {
          throw new Error(
            `A SuperMax plan (Loss & Acceptance Tests) is already locked for this cycle (currently at Echo ${cycle.echoes}/${cycle.requiredEchoes}) so evaluation criteria remain invariant across iterations. Do NOT call \`${PLAN_TOOL}\` again — execute your refinements and submit via \`${SUBMIT_TOOL}\`.`,
          )
        }
        const plan = validatePlanInput(args)
        const target = deps.targetEchoesOf(agent)
        const requiredEchoes = plan.task_class === 'conversational' ? 1 : target
        return { kind: 'plan', plan, requiredEchoes }
      },
      presentCall: (args: any) => ({
        card: 'generic',
        title: `SuperMax Plan: ${typeof args?.task_summary === 'string' ? args.task_summary.slice(0, 60) : 'Task'}`,
        kind: 'other',
      }),
      presentResult: (_args: unknown, result: any) => ({
        card: 'generic',
        title: 'SuperMax Plan Registered',
        content: result.content,
      }),
    }),
    { when: ({ agent }: { agent: Dsh.Agent }) => deps.shouldAdmitTools(agent) },
  )

  ctx.tools.register(
    defineTool({
      name: SUBMIT_TOOL,
      description:
        'SuperMax Phase 2: run your deterministic `verifier_command`, snapshot verified deliverables, and submit the current Echo to the independent Reviewer Subagent for Loss scoring and Acceptance Test verification.',
      parameters: {
        echo: {
          type: 'integer',
          description: '1-based echo number (optional; tracked automatically by SuperMax).',
        },
        design_and_changes: {
          type: 'string',
          required: true,
          description: 'What design/hypothesis was executed in this Echo and how prior required_fixes & verifier_gaps were resolved.',
        },
        deliverable_summary: {
          type: 'string',
          required: true,
          description: 'Detailed summary of the current output, key findings/data, or how to run/verify the result.',
        },
        artifact_paths: {
          type: 'array',
          description: 'Workspace file paths (deliverables, scripts, reports, charts) for snapshotting and direct reviewer inspection.',
          items: { type: 'string' },
        },
        verifier_command: {
          type: 'string',
          description:
            'Deterministic, non-destructive shell command (e.g. `python3 -c "..."` or `node -e "..."` or test suite) executed by SuperMax in the workspace before review; must exit 0 iff all hard constraints hold. Expand assertions monotonically across echoes.',
        },
        restore_best_snapshot: {
          type: 'boolean',
          description:
            'Set true if your recent edits broke workspace files and you want SuperMax to restore the best prior verified Echo checkpoint before running verification and review.',
        },
        self_check: {
          type: 'string',
          required: true,
          description: 'Self-verification performed before submitting (tests run, visual checks, cross-references).',
        },
        continue_beyond_soft_max: {
          type: 'boolean',
          description: 'Set true at or after the soft upper bound if you intentionally want another optimization echo even if criteria pass.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', const: 'submit', required: true },
            echo: { type: 'integer', required: true },
            effectiveClass: { type: 'string', enum: ['task', 'conversational'], required: true },
            requiredEchoes: { type: 'integer', required: true },
            weightedScore: { type: 'number', required: true },
            accepted: { type: 'boolean', required: true },
            grade: { type: 'json', required: true },
            verifier: { type: 'json' },
            isNewBest: { type: 'boolean' },
            regressedFromBest: { type: 'boolean' },
            earlyConverged: { type: 'boolean' },
            restoredFromEcho: { type: 'integer' },
            restoredFiles: { type: 'array', items: { type: 'string' } },
          },
        },
        presentationMeta: (_args: unknown, value: SuperMaxToolMeta) => ({ supermax: value }),
        render: (_args: unknown, value: Extract<SuperMaxToolMeta, { kind: 'submit' }>) => {
          const gateTag = value.accepted
            ? value.earlyConverged
              ? 'ACCEPTED (VERIFIED_SATURATION)'
              : 'ACCEPTED'
            : value.regressedFromBest
              ? 'REGRESSION_DETECTED'
              : 'CONTINUE_ECHO'
          const dimLines = value.grade.dimension_scores
            .map((d) => `  - ${d.name}: ${d.score.toFixed(1)}/10 — ${d.rationale}`)
            .join('\n')
          const lines: string[] = [
            `GATE: ${gateTag} | Echo ${value.echo}/${value.requiredEchoes} | Weighted Score: ${value.weightedScore.toFixed(2)}/10 (pass >= ${config.passScore.toFixed(2)}/10) | Reviewer Verdict: ${value.grade.verdict.toUpperCase()}`,
          ]
          if (value.restoredFromEcho && value.restoredFiles && value.restoredFiles.length > 0) {
            lines.push(
              `Restored Checkpoint: Reverted workspace files [${value.restoredFiles.join(', ')}] from Echo ${value.restoredFromEcho}. Re-read them before editing.`,
            )
          }
          if (value.verifier?.ran) {
            lines.push(
              `Executable Verifier: ${value.verifier.passed ? 'PASSED (exit 0)' : `FAILED (exit ${value.verifier.exitCode})`} [${value.verifier.durationMs}ms]${!value.verifier.passed && value.verifier.outputSnippet ? `\nVerifier Output:\n${value.verifier.outputSnippet.slice(0, 800)}` : ''}`,
            )
          }
          if (value.isNewBest) {
            lines.push(`Best-of-Echo Checkpoint: Echo ${value.echo} recorded as new best workspace snapshot (${value.weightedScore.toFixed(2)}/10).`)
          } else if (value.regressedFromBest) {
            lines.push(
              `REGRESSION ALERT: Echo ${value.echo} degraded below your best prior checkpoint! Revert the breaking edit (or pass \`restore_best_snapshot: true\` on next submit) and apply a surgical fix.`,
            )
          }
          lines.push(`Passed Tests: ${value.grade.passed_test_ids.join(', ') || '(none)'}`)
          lines.push(`Failed Tests: ${value.grade.failed_test_ids.join(', ') || '(none)'}`)
          lines.push(`Dimension Scores:\n${dimLines || '  (none)'}`)

          if (value.grade.defects_found.length > 0) {
            lines.push(`Defects Found:\n- ${value.grade.defects_found.join('\n- ')}`)
          }
          if (!value.accepted) {
            if (value.grade.required_fixes.length > 0) {
              lines.push(`Required Fixes for Echo ${value.echo + 1}:\n- ${value.grade.required_fixes.join('\n- ')}`)
            }
            if (value.grade.verifier_gaps && value.grade.verifier_gaps.length > 0) {
              lines.push(
                `Verifier Ratchet Additions for Echo ${value.echo + 1} (add these deterministic checks into \`verifier_command\`):\n- ${value.grade.verifier_gaps.join('\n- ')}`,
              )
            }
            if (value.grade.needs_user_decision && value.grade.suggested_questions.length > 0) {
              lines.push(
                `User Decision Needed: Call \`ask_user_question\` (blocking) for: ${value.grade.suggested_questions.join(' | ')}`,
              )
            }
            lines.push(
              `Next Action: Immediately execute Echo ${value.echo + 1} addressing the items above (expanding \`verifier_command\` monotonically), then call \`${SUBMIT_TOOL}\` again. Do NOT end your turn yet.`,
            )
          } else {
            lines.push(
              `Acceptance Gate PASSED after ${value.echo} echo(es)${value.earlyConverged ? ' via verified deterministic saturation' : ''}. You may now deliver the final polished response to the user (and if an active /goal objective is now fully satisfied, you may call \`update_goal(action: "complete")\`).`,
            )
          }
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      execute: async (rawArgs: any, exec: any): Promise<SuperMaxToolMeta> => {
        const agent: Dsh.Agent | undefined = exec?.agent
        if (!agent || !deps.isOn(agent)) {
          throw new Error('SuperMax is not active on this session.')
        }
        const cycle = deps.cycleOf(agent)
        if (!cycle.plan) {
          throw new Error(`Call \`${PLAN_TOOL}\` first before calling \`${SUBMIT_TOOL}\`.`)
        }
        const echoIndex = cycle.echoes + 1
        const targetEchoes = deps.targetEchoesOf(agent)
        const softMaxEchoes = deps.softMaxOf(agent)
        const workspaceDir = await deps.workspaceDirOf(agent, exec?.signal)
        const sessionId = deps.sessionIdOf(agent)

        const artifactPaths = Array.isArray(rawArgs?.artifact_paths)
          ? rawArgs.artifact_paths.filter((p: unknown): p is string => typeof p === 'string')
          : []

        let restoredFromEcho: number | null = null
        let restoredFiles: string[] = []
        if (rawArgs?.restore_best_snapshot === true && sessionId) {
          const restored = restoreBestEchoSnapshot({ sessionId, workspaceDir })
          restoredFromEcho = restored.restoredEcho
          restoredFiles = restored.restoredFiles
        }

        const verifierCommand = typeof rawArgs?.verifier_command === 'string' ? rawArgs.verifier_command : undefined
        const verifier = await runExecutableVerifier({
          command: verifierCommand,
          cwd: workspaceDir,
          signal: exec?.signal,
        })

        const maxEffort = await deps.maxEffortOf(agent, exec?.signal)
        const effectiveRequired = cycle.effectiveClass === 'conversational' ? 1 : targetEchoes
        const grade = await runReviewerSubagent({
          ctx,
          agent,
          signal: exec?.signal,
          maxEffort,
          promptSnippet: cycle.promptSnippet,
          plan: cycle.plan,
          echoIndex,
          requiredEchoes: effectiveRequired,
          submission: {
            echo: typeof rawArgs?.echo === 'number' ? rawArgs.echo : echoIndex,
            design_and_changes: String(rawArgs?.design_and_changes ?? ''),
            deliverable_summary: String(rawArgs?.deliverable_summary ?? ''),
            artifact_paths: artifactPaths.length > 0 ? artifactPaths : undefined,
            verifier_command: verifierCommand,
            self_check: String(rawArgs?.self_check ?? ''),
          },
          verifier,
          echoHistory: cycle.echoHistory,
          bestEcho: cycle.bestEcho,
          bestScore: cycle.bestScore,
          goalObjective: deps.activeGoalObjectiveOf(agent),
          reviewerGuidance: config.reviewerGuidance || undefined,
        })

        const outcome = evaluateSubmission({
          plan: cycle.plan,
          previousEchoes: cycle.echoes,
          previousEffectiveClass: cycle.effectiveClass,
          previousHistory: cycle.echoHistory,
          previousBestEcho: cycle.bestEcho,
          previousBestScore: cycle.bestScore,
          previousBestAllPassed: cycle.bestAllPassed,
          grade,
          verifier,
          minEchoes: targetEchoes,
          softMaxEchoes,
          passScore: config.passScore,
          continueBeyondSoftMax: rawArgs?.continue_beyond_soft_max === true,
        })

        if (outcome.isNewBest && sessionId && artifactPaths.length > 0) {
          captureBestEchoSnapshot({
            sessionId,
            workspaceDir,
            echo: outcome.echo,
            score: outcome.weightedScore,
            artifactPaths,
          })
        }

        return {
          kind: 'submit',
          echo: outcome.echo,
          effectiveClass: outcome.effectiveClass,
          requiredEchoes: outcome.requiredEchoes,
          weightedScore: outcome.weightedScore,
          accepted: outcome.accepted,
          grade,
          ...(verifier.ran ? { verifier } : {}),
          isNewBest: outcome.isNewBest,
          regressedFromBest: outcome.regressedFromBest,
          earlyConverged: outcome.earlyConverged,
          ...(restoredFromEcho !== null ? { restoredFromEcho, restoredFiles } : {}),
        }
      },
      presentCall: (args: any) => ({
        card: 'generic',
        title: `SuperMax Review${typeof args?.echo === 'number' ? ` (Echo ${args.echo})` : ''}`,
        kind: 'other',
      }),
      presentResult: (_args: unknown, result: any) => {
        const sm = result?.meta?.supermax as Extract<SuperMaxToolMeta, { kind: 'submit' }> | undefined
        const badge = sm?.accepted ? 'ACCEPTED' : sm?.regressedFromBest ? 'REGRESSED' : 'ITERATE'
        const title = sm
          ? `SuperMax Echo ${sm.echo}/${sm.requiredEchoes} · ${sm.weightedScore.toFixed(1)}/10 · ${badge}`
          : 'SuperMax Review'
        return {
          card: 'generic',
          title,
          content: result.content,
        }
      },
    }),
    { when: ({ agent }: { agent: Dsh.Agent }) => deps.shouldAdmitTools(agent) },
  )
}

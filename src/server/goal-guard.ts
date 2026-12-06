/**
 * `/goal` coordination & tool guard.
 *
 * Ensures SuperMax's in-turn review cycle cooperates cleanly with `/goal`:
 *   - Blocks model-initiated `create_goal` while SuperMax is active;
 *   - Prevents model-initiated `update_goal` objective edits, pauses, or resumes;
 *   - Requires `cycle.accepted === true` in the current round before allowing
 *     `update_goal(action: "complete")`.
 */
import type { CycleState } from './cycle.ts'

export interface GuardDenial {
  readonly reason: string
  readonly info: { readonly name: string; readonly code: string }
}

/** Pure synchronous guard decision — unit-tested directly. */
export function evaluateGoalToolGuard(
  toolName: string,
  rawArgs: unknown,
  superMaxOn: boolean,
  cycle: CycleState | undefined,
): GuardDenial | undefined {
  if (!superMaxOn) return undefined

  if (toolName === 'create_goal') {
    return {
      reason:
        'SuperMax is active and orchestrates deep iterative execution directly; do not call `create_goal`. Use `supermax_plan` and `supermax_submit` instead.',
      info: { name: 'SuperMaxGoalGuard', code: 'SUPERMAX_CREATE_GOAL_DENIED' },
    }
  }

  if (toolName !== 'update_goal') return undefined

  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const action = typeof args.action === 'string' ? args.action : ''

  if (action === 'edit' || action === 'pause' || action === 'resume') {
    return {
      reason: `SuperMax protects the active goal objective during echo iterations: model-initiated \`update_goal(action: "${action}")\` is not permitted.`,
      info: { name: 'SuperMaxGoalGuard', code: 'SUPERMAX_GOAL_OBJECTIVE_PROTECTED' },
    }
  }

  if (action === 'complete') {
    if (!cycle || !cycle.accepted) {
      const progress = cycle ? `${cycle.echoes}/${cycle.requiredEchoes} echoes, phase=${cycle.phase}` : 'no active cycle'
      return {
        reason: `Cannot mark goal complete yet: SuperMax acceptance gate has NOT passed in this round (${progress}). Complete \`supermax_plan\` and run \`supermax_submit\` until the reviewer returns GATE: ACCEPTED before calling \`update_goal(action: "complete")\`.`,
        info: { name: 'SuperMaxGoalGuard', code: 'SUPERMAX_GATE_PENDING' },
      }
    }
    return undefined
  }

  if (action === 'blocked') {
    const allowed = !!cycle && (cycle.needsUserDecision || cycle.echoes >= cycle.requiredEchoes)
    if (!allowed) {
      return {
        reason:
          'Cannot mark goal blocked before completing the SuperMax diagnostic echoes (or confirming a genuine user-decision blocker via `supermax_submit` / `ask_user_question`).',
        info: { name: 'SuperMaxGoalGuard', code: 'SUPERMAX_PREMATURE_BLOCK' },
      }
    }
    return undefined
  }

  return undefined
}

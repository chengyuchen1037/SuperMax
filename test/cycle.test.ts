import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  applyPlanMeta,
  computeWeightedScore,
  evaluateSubmission,
  initialCycle,
  looksLikeProseQuestion,
  validatePlanInput,
  type PlanRecord,
  type ReviewGrade,
} from '../src/server/cycle.ts'
import { evaluateGoalToolGuard } from '../src/server/goal-guard.ts'
import { normalizeReviewGrade } from '../src/server/reviewer.ts'
import { captureBestEchoSnapshot, cleanupSessionSnapshots, restoreBestEchoSnapshot } from '../src/server/snapshots.ts'
import { applyEvent, initialState, stateSchema } from '../src/server/state.ts'
import { runExecutableVerifier } from '../src/server/verifier.ts'

function samplePlan(taskClass: 'task' | 'conversational' = 'task'): PlanRecord {
  return validatePlanInput({
    task_summary: 'Implement rate-limited token bucket middleware with unit tests',
    task_class: taskClass,
    decomposition: ['Design bucket state', 'Implement middleware handler', 'Add boundary unit tests'],
    loss_dimensions: [
      { name: 'Correctness', weight: 4, rubric: 'Exact refill and burst semantics' },
      { name: 'Edge Cases', weight: 4, rubric: 'Handles clock skew and zero burst' },
      { name: 'Code Clarity', weight: 2, rubric: 'Readable types and clean structure' },
    ],
    acceptance_tests: [
      { id: 'T1', criterion: 'Requests within burst pass immediately', verification_method: 'Unit test' },
      { id: 'T2', criterion: 'Requests exceeding refill rate return 429', verification_method: 'Unit test' },
      { id: 'T3', criterion: 'TypeScript build succeeds without errors', verification_method: 'tsc check' },
    ],
    echo_workflow: 'Design -> Execute -> Run tests -> Self-check -> Reviewer score across >= 4 echoes',
  })
}

function sampleGrade(overrides: Partial<ReviewGrade> = {}): ReviewGrade {
  return {
    dimension_scores: [
      { name: 'Correctness', score: 9, rationale: 'Exact refill logic' },
      { name: 'Edge Cases', score: 9, rationale: 'Verified boundary cases' },
      { name: 'Code Clarity', score: 8, rationale: 'Clean types' },
    ],
    weighted_score: 8.8,
    passed_test_ids: ['T1', 'T2', 'T3'],
    failed_test_ids: [],
    defects_found: [],
    required_fixes: [],
    downgrade_justified: false,
    verdict: 'accept',
    needs_user_decision: false,
    suggested_questions: [],
    ...overrides,
  }
}

test('validatePlanInput normalizes weights and validates task minimums', () => {
  const plan = samplePlan('task')
  const sum = plan.loss_dimensions.reduce((a, d) => a + d.weight, 0)
  assert.ok(Math.abs(sum - 1) < 1e-6)
  assert.throws(
    () =>
      validatePlanInput({
        task_summary: 'Too few dims',
        task_class: 'task',
        decomposition: ['a', 'b'],
        loss_dimensions: [{ name: 'only-one', weight: 1, rubric: 'r' }],
        acceptance_tests: [{ id: 'T1', criterion: 'c', verification_method: 'm' }],
        echo_workflow: 'Design -> Execute -> Output -> Loss',
      }),
    /loss_dimensions/,
  )
})

test('evaluateSubmission enforces hard minEchoes=4 even when early echoes score 9+/10', () => {
  const plan = samplePlan('task')
  const perfect = sampleGrade()

  for (let prev = 0; prev < 3; prev++) {
    const out = evaluateSubmission({
      plan,
      previousEchoes: prev,
      previousEffectiveClass: 'task',
      grade: perfect,
      minEchoes: 4,
      softMaxEchoes: 8,
      passScore: 8,
    })
    assert.equal(out.echo, prev + 1)
    assert.equal(out.accepted, false, `Echo ${prev + 1} must NOT be accepted before 4 echoes`)
  }

  const echo4 = evaluateSubmission({
    plan,
    previousEchoes: 3,
    previousEffectiveClass: 'task',
    grade: perfect,
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(echo4.echo, 4)
  assert.equal(echo4.accepted, true)
  assert.equal(echo4.weightedScore, 8.8)
})

test('evaluateSubmission rejects Echo 4 when tests fail or score < passScore', () => {
  const plan = samplePlan('task')
  const failedTest = evaluateSubmission({
    plan,
    previousEchoes: 3,
    previousEffectiveClass: 'task',
    grade: sampleGrade({ passed_test_ids: ['T1', 'T2'], failed_test_ids: ['T3'] }),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(failedTest.accepted, false)
  assert.match(failedTest.reasonsNotAccepted.join(' '), /T3/)

  const lowScore = evaluateSubmission({
    plan,
    previousEchoes: 3,
    previousEffectiveClass: 'task',
    grade: sampleGrade({
      dimension_scores: [
        { name: 'Correctness', score: 6, rationale: 'Off-by-one refill interval' },
        { name: 'Edge Cases', score: 8, rationale: 'OK' },
        { name: 'Code Clarity', score: 7, rationale: 'OK' },
      ],
    }),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(lowScore.accepted, false)
  assert.equal(lowScore.weightedScore, 7)
})

test('conversational classification is upgraded to full task echoes when reviewer rejects downgrade', () => {
  const plan = samplePlan('conversational')
  const rejected = evaluateSubmission({
    plan,
    previousEchoes: 0,
    previousEffectiveClass: 'conversational',
    grade: sampleGrade({ downgrade_justified: false }),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(rejected.effectiveClass, 'task')
  assert.equal(rejected.requiredEchoes, 4)
  assert.equal(rejected.accepted, false)

  const genuineGreeting = evaluateSubmission({
    plan,
    previousEchoes: 0,
    previousEffectiveClass: 'conversational',
    grade: sampleGrade({ downgrade_justified: true }),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(genuineGreeting.effectiveClass, 'conversational')
  assert.equal(genuineGreeting.requiredEchoes, 1)
  assert.equal(genuineGreeting.accepted, true)
})

test('softMaxEchoes allows voluntary continuation beyond 8 with no hard cap', () => {
  const plan = samplePlan('task')
  const keepGoing = evaluateSubmission({
    plan,
    previousEchoes: 7,
    previousEffectiveClass: 'task',
    grade: sampleGrade(),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
    continueBeyondSoftMax: true,
  })
  assert.equal(keepGoing.echo, 8)
  assert.equal(keepGoing.reachedSoftMax, true)
  assert.equal(keepGoing.accepted, false)

  const echo10Done = evaluateSubmission({
    plan,
    previousEchoes: 9,
    previousEffectiveClass: 'task',
    grade: sampleGrade(),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
    continueBeyondSoftMax: false,
  })
  assert.equal(echo10Done.echo, 10)
  assert.equal(echo10Done.accepted, true)
})

test('looksLikeProseQuestion detects confirmation/question endings in EN and ZH', () => {
  assert.equal(looksLikeProseQuestion('I completed step 1. Should I proceed to step 2?'), true)
  assert.equal(looksLikeProseQuestion('第一版图表已生成，您看可以吗？'), true)
  assert.equal(looksLikeProseQuestion('方案已准备好，是否继续执行下一步。'), true)
  assert.equal(looksLikeProseQuestion('All 4 echoes completed and verified; final report saved to report.md.'), false)
})

test('/goal tool guard protects objective and gates completion on cycle acceptance', () => {
  const plan = samplePlan('task')
  const cyclePending = applyEvent(
    initialState({ defaultOn: true }),
    { type: 'user/message', data: { content: [{ type: 'text', text: 'Build X' }], source: { kind: 'user' } } },
    { defaultOn: true },
  ).cycle

  // Disallow model-initiated create_goal while SuperMax is on
  assert.equal(evaluateGoalToolGuard('create_goal', { objective: 'x' }, true, cyclePending)?.info.code, 'SUPERMAX_CREATE_GOAL_DENIED')
  assert.equal(evaluateGoalToolGuard('create_goal', { objective: 'x' }, false, cyclePending), undefined)

  // Protect objective from edit/pause/resume
  for (const action of ['edit', 'pause', 'resume']) {
    assert.equal(
      evaluateGoalToolGuard('update_goal', { action }, true, cyclePending)?.info.code,
      'SUPERMAX_GOAL_OBJECTIVE_PROTECTED',
    )
  }

  // Block complete until SuperMax gate is accepted
  assert.equal(evaluateGoalToolGuard('update_goal', { action: 'complete' }, true, cyclePending)?.info.code, 'SUPERMAX_GATE_PENDING')
  const cycleAccepted = { ...cyclePending, plan, echoes: 4, accepted: true, phase: 'accepted' as const }
  assert.equal(evaluateGoalToolGuard('update_goal', { action: 'complete' }, true, cycleAccepted), undefined)

  // Block premature blocked status
  assert.equal(evaluateGoalToolGuard('update_goal', { action: 'blocked' }, true, cyclePending)?.info.code, 'SUPERMAX_PREMATURE_BLOCK')
  assert.equal(evaluateGoalToolGuard('update_goal', { action: 'blocked' }, true, { ...cyclePending, needsUserDecision: true }), undefined)
})

test('applyPlanMeta preserves existing plan and echo count on duplicate call', () => {
  const plan1 = samplePlan('task')
  const plan2 = samplePlan('conversational')
  const c1 = applyPlanMeta(initialCycle(4), plan1, 4)
  const cAfterEcho2 = { ...c1, echoes: 2, lastScore: 8.4 }
  const cLocked = applyPlanMeta(cAfterEcho2, plan2, 4)
  assert.equal(cLocked.echoes, 2, 'echo count must never reset to 0 mid-cycle')
  assert.equal(cLocked.effectiveClass, 'task', 'cannot downgrade task_class mid-cycle')
  assert.deepEqual(cLocked.plan, plan1, 'original Loss & Acceptance Tests remain invariant')
})

test('projection folds full 4-echo cycle and goal-round cycle cleanly and passes stateSchema', () => {
  const plan = samplePlan('task')
  const gradeIter = normalizeReviewGrade(sampleGrade({ verdict: 'revise', weighted_score: 7.2 }), plan)
  const gradePass = normalizeReviewGrade(sampleGrade({ verdict: 'accept' }), plan)

  const events = [
    { type: 'user/message', data: { content: [{ type: 'text', text: 'Draw chart' }], source: { kind: 'user' } } },
    { type: 'tool/result', data: { meta: { supermax: { kind: 'plan', plan, requiredEchoes: 4 } } } },
    ...[1, 2, 3].map((echo) => ({
      type: 'tool/result',
      data: {
        meta: {
          supermax: {
            kind: 'submit',
            echo,
            effectiveClass: 'task',
            requiredEchoes: 4,
            weightedScore: computeWeightedScore(plan, gradeIter.dimension_scores),
            accepted: false,
            grade: gradeIter,
          },
        },
      },
    })),
    {
      type: 'tool/result',
      data: {
        meta: {
          supermax: {
            kind: 'submit',
            echo: 4,
            effectiveClass: 'task',
            requiredEchoes: 4,
            weightedScore: computeWeightedScore(plan, gradePass.dimension_scores),
            accepted: true,
            grade: gradePass,
          },
        },
      },
    },
  ]

  const s = events.reduce((acc, e) => applyEvent(acc, e, { defaultOn: true, minEchoes: 4 }), initialState({ defaultOn: true }))
  assert.equal(s.cycle.echoes, 4)
  assert.equal(s.cycle.accepted, true)
  assert.equal(s.cycle.phase, 'accepted')
  assert.doesNotThrow(() => stateSchema.parse(s))

  const afterTurn = applyEvent(s, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }, { defaultOn: true })
  assert.equal(afterTurn.cycle.phase, 'idle')
  assert.equal(afterTurn.cycle.lastScore, 8.8)

  const goalRoundState = applyEvent(
    afterTurn,
    {
      type: 'user/message',
      data: {
        content: [{ type: 'text', text: '<goal_round>Round 2</goal_round>' }],
        source: { kind: 'goal', goalId: 'g1', revision: 1, round: 2 },
      },
    },
    { defaultOn: true },
  )
  assert.equal(goalRoundState.cycle.phase, 'planning')
  assert.deepEqual(goalRoundState.cycle.goalRound, { goalId: 'g1', revision: 1, round: 2 })
})

test('Route B executable verifier blocks false acceptance on non-zero exit and unlocks verified saturation at >= 9.3/10', async () => {
  const plan = samplePlan('task')
  const ws = mkdtempSync(join(tmpdir(), 'smx-ver-'))
  try {
    const failReport = await runExecutableVerifier({
      command: 'node -e "console.error(\'invariant broken\'); process.exit(2)"',
      cwd: ws,
    })
    assert.equal(failReport.ran, true)
    assert.equal(failReport.passed, false)
    assert.equal(failReport.exitCode, 2)

    // Even at Echo 4 with a 9.5 reviewer score, a failing executable verifier MUST block acceptance (FAR = 0)
    const blocked = evaluateSubmission({
      plan,
      previousEchoes: 3,
      previousEffectiveClass: 'task',
      grade: sampleGrade({
        dimension_scores: [
          { name: 'Correctness', score: 9.5, rationale: 'Looks fine' },
          { name: 'Edge Cases', score: 9.5, rationale: 'Looks fine' },
          { name: 'Code Clarity', score: 9.5, rationale: 'Clean' },
        ],
      }),
      verifier: failReport,
      minEchoes: 4,
      softMaxEchoes: 8,
      passScore: 8,
    })
    assert.equal(blocked.accepted, false)
    assert.match(blocked.reasonsNotAccepted.join(' '), /Executable acceptance verifier/)

    // Verified saturation at Echo 3 of soft target 4: requires 2 consecutive passing verifier echoes + >= 9.3 zero-defect grade
    const passReport = await runExecutableVerifier({
      command: 'node -e "process.exit(0)"',
      cwd: ws,
    })
    assert.equal(passReport.passed, true)

    const saturatedEcho3 = evaluateSubmission({
      plan,
      previousEchoes: 2,
      previousEffectiveClass: 'task',
      previousHistory: [
        { echo: 1, weightedScore: 7.5, allTestsPassed: false, verifierRan: true, verifierPassed: false, failedTestIds: ['T2'] },
        { echo: 2, weightedScore: 9.0, allTestsPassed: true, verifierRan: true, verifierPassed: true, failedTestIds: [] },
      ],
      previousBestEcho: 2,
      previousBestScore: 9.0,
      previousBestAllPassed: true,
      grade: sampleGrade({
        dimension_scores: [
          { name: 'Correctness', score: 9.6, rationale: 'Proven optimal' },
          { name: 'Edge Cases', score: 9.5, rationale: 'All edge cases verified' },
          { name: 'Code Clarity', score: 9.4, rationale: 'Crisp' },
        ],
        defects_found: [],
        required_fixes: [],
        verifier_gaps: [],
      }),
      verifier: passReport,
      minEchoes: 4,
      softMaxEchoes: 8,
      passScore: 8,
    })
    assert.equal(saturatedEcho3.echo, 3)
    assert.equal(saturatedEcho3.earlyConverged, true)
    assert.equal(saturatedEcho3.accepted, true)
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})

test('Route B Best-of-Echo snapshots detect late-echo regressions and restore clean workspace artifacts', () => {
  const plan = samplePlan('task')
  const regressed = evaluateSubmission({
    plan,
    previousEchoes: 3,
    previousEffectiveClass: 'task',
    previousBestEcho: 3,
    previousBestScore: 9.2,
    previousBestAllPassed: true,
    grade: sampleGrade({
      dimension_scores: [
        { name: 'Correctness', score: 8.2, rationale: 'Minor regression' },
        { name: 'Edge Cases', score: 8.4, rationale: 'OK' },
        { name: 'Code Clarity', score: 8.5, rationale: 'OK' },
      ],
    }),
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
  })
  assert.equal(regressed.regressedFromBest, true)
  assert.equal(regressed.accepted, false, 'Echo 4 regression below Echo 3 (9.2 -> 8.34) must be intercepted')

  const ws = mkdtempSync(join(tmpdir(), 'smx-snap-'))
  const sid = 'unit-snap-sess'
  try {
    writeFileSync(join(ws, 'out.json'), '{"v":3,"ok":true}', 'utf8')
    const captured = captureBestEchoSnapshot({
      sessionId: sid,
      workspaceDir: ws,
      echo: 3,
      score: 9.2,
      artifactPaths: ['out.json', '../outside.txt'],
    })
    assert.deepEqual(captured, ['out.json'])

    // Simulate broken Echo 4 edit
    writeFileSync(join(ws, 'out.json'), '{"v":4,"broken":true}', 'utf8')
    const restored = restoreBestEchoSnapshot({ sessionId: sid, workspaceDir: ws })
    assert.equal(restored.restoredEcho, 3)
    assert.deepEqual(restored.restoredFiles, ['out.json'])
    assert.equal(readFileSync(join(ws, 'out.json'), 'utf8'), '{"v":3,"ok":true}')
  } finally {
    cleanupSessionSnapshots(sid)
    rmSync(ws, { recursive: true, force: true })
  }
})

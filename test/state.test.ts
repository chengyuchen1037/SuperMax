import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyEvent,
  currentSelection,
  effectiveOn,
  effectiveTargetEchoes,
  initialState,
  parseCommandSpec,
  parseIntent,
  projectionDefinition,
  stateSchema,
  targetOn,
  type SuperMaxState,
} from '../src/server/state.ts'

const fold = (events: { type: string; data?: any }[], defaultOn = false): SuperMaxState =>
  events.reduce((s, e) => applyEvent(s, e, defaultOn), initialState())

const run = (commandId: string, args: string) => ({ type: 'command/run', data: { name: 'supermax', commandId, args } })
const done = (commandId: string, kind = 'success') => ({ type: 'command/done', data: { commandId, kind } })
const sel = (reasoningEffort?: string, model = 'm1') => ({
  type: 'model/selection',
  data: { provider: 'p', model, ...(reasoningEffort ? { reasoningEffort } : {}) },
})
const header = (reasoningEffort: string, defaulted = false, model = 'm1') => ({
  type: 'request/header',
  data: { header: { config: { provider: 'p', model, reasoningEffort }, adapterDefaults: defaulted ? { reasoningEffort: true } : undefined } },
})

test('parseIntent and parseCommandSpec grammar (including 2/4/8 soft iteration tiers)', () => {
  assert.equal(parseIntent(''), 'on')
  assert.equal(parseIntent(' ON '), 'on')
  assert.equal(parseIntent('off'), 'off')
  assert.equal(parseIntent('status'), 'status')
  assert.equal(parseIntent('2'), 'on')
  assert.equal(parseIntent('4'), 'on')
  assert.equal(parseIntent('8'), 'on')
  assert.equal(parseIntent('3'), undefined)
  assert.equal(parseIntent('maybe'), undefined)

  assert.deepEqual(parseCommandSpec('8'), { intent: 'on', tier: 8 })
  assert.deepEqual(parseCommandSpec('on 2'), { intent: 'on', tier: 2 })
  assert.deepEqual(parseCommandSpec('tier 4'), { intent: 'on', tier: 4 })
})

test('fresh session is off unless defaultOn', () => {
  assert.equal(effectiveOn(initialState(), false), false)
  assert.equal(effectiveOn(initialState(), true), true)
})

test('on → off round trip via command events, captures pre-on selection', () => {
  const s1 = fold([header('high', true), run('c1', 'on'), sel('max'), done('c1')])
  assert.equal(effectiveOn(s1, false), true)
  assert.deepEqual(s1.restore, { provider: 'p', model: 'm1' }, 'adapter-defaulted effort is restored as "no pin"')
  assert.deepEqual(currentSelection(s1), { provider: 'p', model: 'm1', reasoningEffort: 'max' })

  const s2 = [run('c2', 'off'), sel(), done('c2')].reduce((s, e) => applyEvent(s, e), s1)
  assert.equal(effectiveOn(s2, false), false)
  assert.equal(s2.restore, null)
})

test('selecting 2 / 4 / 8 soft iteration preference persists across toggles and updates requiredEchoes', () => {
  const s1 = fold([sel('medium'), run('c1', '8'), sel('max'), done('c1')])
  assert.equal(effectiveOn(s1, false), true)
  assert.equal(s1.preferredEchoes, 8)
  assert.equal(effectiveTargetEchoes(s1, 4), 8)
  assert.equal(s1.cycle.requiredEchoes, 8)
  assert.deepEqual(s1.restore, { provider: 'p', model: 'm1', reasoningEffort: 'medium' })

  // Switch from 8 -> 2 while already ON preserves original restore point
  const s2 = [run('c2', '2'), done('c2')].reduce((s, e) => applyEvent(s, e), s1)
  assert.equal(s2.preferredEchoes, 2)
  assert.equal(s2.cycle.requiredEchoes, 2)
  assert.deepEqual(s2.restore, { provider: 'p', model: 'm1', reasoningEffort: 'medium' })

  // Turn OFF -> turn back ON with plain `/supermax on` remembers preferred tier 2
  const s3 = [run('c3', 'off'), done('c3'), run('c4', 'on'), done('c4')].reduce((s, e) => applyEvent(s, e), s2)
  assert.equal(effectiveOn(s3, false), true)
  assert.equal(s3.preferredEchoes, 2)
  assert.equal(s3.cycle.requiredEchoes, 2)
})

test('explicitly pinned effort is captured exactly', () => {
  const s = fold([sel('low'), run('c1', 'on'), sel('max'), done('c1')])
  assert.deepEqual(s.restore, { provider: 'p', model: 'm1', reasoningEffort: 'low' })
})

test('failed command changes nothing', () => {
  const s = fold([run('c1', '8'), done('c1', 'error')])
  assert.equal(effectiveOn(s, false), false)
  assert.equal(s.preferredEchoes, null)
  assert.equal(s.running, null)
  assert.equal(s.restore, null)
})

test('status and foreign commands do not touch state', () => {
  const s = fold([run('c1', 'status'), done('c1'), { type: 'command/run', data: { name: 'plan', commandId: 'x', args: '' } }])
  assert.deepEqual(s, initialState())
})

test('turning on twice keeps the original restore point', () => {
  const s = fold([sel('low'), run('c1', 'on'), sel('max'), done('c1'), run('c2', 'on'), done('c2')])
  assert.deepEqual(s.restore, { provider: 'p', model: 'm1', reasoningEffort: 'low' })
})

test('defaultOn session explicitly turned off stays off', () => {
  const s = fold([run('c1', 'off'), done('c1')], true)
  assert.equal(effectiveOn(s, true), false)
})

test('selection fold mirrors core: header retires matching pending', () => {
  const s = fold([sel('max'), header('max')])
  assert.equal(s.pending, null)
  assert.deepEqual(s.lastUsed, { provider: 'p', model: 'm1', reasoningEffort: 'max' })
})

test('supermax-sourced user messages are counted, others are not', () => {
  const s = fold([
    { type: 'user/message', data: { source: { kind: 'supermax' } } },
    { type: 'user/message', data: { message: { source: { kind: 'supermax' } } } },
    { type: 'user/message', data: { source: { kind: 'user' } } },
  ])
  assert.equal(s.injected, 2)
})

test('state always satisfies its schema (persisted snapshots must round-trip)', () => {
  const s = fold([
    header('high'),
    run('c1', '8'),
    sel('max'),
    done('c1'),
    { type: 'user/message', data: { source: { kind: 'supermax' } } },
  ])
  assert.doesNotThrow(() => stateSchema.parse(s))
})

test('targetOn reflects in-flight /supermax off before command/done lands', () => {
  const sOn = fold([sel('low'), run('c1', 'on'), sel('max'), done('c1')])
  assert.equal(targetOn(sOn, false), true)
  const sStopping = applyEvent(sOn, run('c2', 'off'))
  assert.equal(effectiveOn(sStopping, false), true, 'committed state is still on until command/done')
  assert.equal(targetOn(sStopping, false), false, 'targetOn is already false so restore selection is not overwritten')
})

test('wire view reflects pending, preferredEchoes, and config', () => {
  const def = projectionDefinition({ defaultOn: false, tokenMultiplier: 4, minEchoes: 4 })
  const s = fold([run('c1', 'on')])
  assert.deepEqual(def.wire.view(s), {
    on: false,
    pending: true,
    tokenMultiplier: 4,
    minEchoes: 4,
    preferredEchoes: 4,
    phase: 'idle',
    echo: 0,
    requiredEchoes: 4,
    lastScore: null,
    bestEcho: null,
    bestScore: null,
  })
  assert.doesNotThrow(() => def.wire.viewSchema.parse(def.wire.view(s)))
})

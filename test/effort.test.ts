import { test } from 'node:test'
import assert from 'node:assert/strict'
import { highestEffort, maxSelection, restoreSelection } from '../src/server/effort.ts'
import { resolveConfig } from '../src/server/config.ts'

test('highestEffort takes the last (greatest) adapter effort', () => {
  assert.equal(highestEffort([{ id: 'off' }, { id: 'low' }, { id: 'high' }, { id: 'max' }]), 'max')
  assert.equal(highestEffort([{ id: 'minimal' }, { id: 'xhigh' }]), 'xhigh')
  assert.equal(highestEffort([]), undefined)
  assert.equal(highestEffort(undefined), undefined)
})

test('maxSelection is a no-op when already at max or no reasoning control', () => {
  const cur = { provider: 'p', model: 'm', reasoningEffort: 'high' }
  assert.deepEqual(maxSelection(cur, 'max'), { provider: 'p', model: 'm', reasoningEffort: 'max' })
  assert.equal(maxSelection({ ...cur, reasoningEffort: 'max' }, 'max'), undefined)
  assert.equal(maxSelection(cur, undefined), undefined)
  assert.equal(maxSelection(undefined, 'max'), undefined)
})

test('restoreSelection: same route restores exact effort', () => {
  assert.deepEqual(
    restoreSelection({ provider: 'p', model: 'm', reasoningEffort: 'max' }, { provider: 'p', model: 'm', reasoningEffort: 'low' }),
    { provider: 'p', model: 'm', reasoningEffort: 'low' },
  )
})

test('restoreSelection: unpinned or unknown before → adapter default (no effort)', () => {
  assert.deepEqual(restoreSelection({ provider: 'p', model: 'm', reasoningEffort: 'max' }, { provider: 'p', model: 'm' }), { provider: 'p', model: 'm' })
  assert.deepEqual(restoreSelection({ provider: 'p', model: 'm', reasoningEffort: 'max' }, null), { provider: 'p', model: 'm' })
})

test('restoreSelection: never undoes a model switch made while on', () => {
  assert.deepEqual(
    restoreSelection({ provider: 'p', model: 'm2', reasoningEffort: 'max' }, { provider: 'p', model: 'm1', reasoningEffort: 'low' }),
    { provider: 'p', model: 'm2' },
  )
})

test('config defaults and validation', () => {
  assert.deepEqual(resolveConfig(undefined), {
    defaultOn: false,
    tokenMultiplier: 4,
    minEchoes: 4,
    softMaxEchoes: 8,
    passScore: 8,
    maxConsecutiveEmptySteers: 6,
    policyGuidance: '',
    reviewerGuidance: '',
  })
  assert.equal(resolveConfig({ defaultOn: true }).defaultOn, true)
  assert.equal(resolveConfig({ passScore: 8.5 }).passScore, 8.5)
  assert.equal(resolveConfig({ policyGuidance: '  verify invariants  ' }).policyGuidance, 'verify invariants')
  assert.throws(() => resolveConfig({ policyGuidance: 'x'.repeat(2001) }), /RRSI budget/)
  assert.throws(() => resolveConfig({ bogus: 1 }), /unknown key/)
  assert.throws(() => resolveConfig({ minEchoes: 0 }), /minEchoes/)
  assert.throws(() => resolveConfig({ minEchoes: 5, softMaxEchoes: 4 }), /softMaxEchoes/)
  assert.throws(() => resolveConfig({ passScore: 11 }), /passScore/)
  assert.throws(() => resolveConfig({ defaultOn: 'yes' }), /boolean/)
})

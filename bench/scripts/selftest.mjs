#!/usr/bin/env node
/**
 * Offline self-test for SuperMax benchmark tasks and configuration:
 *   - Validates `bench/manifest.json` structure, presets, and patch files
 *   - Runs `--self-test` on every task's deterministic Python scorer (`score.py`)
 *     to verify score-ladder ordering (`draft < feasible < optimal == 100.0`).
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runTaskSelfTest } from '../lib/scorer.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(benchRoot, 'manifest.json'), 'utf8'))

let failed = 0

for (const mode of manifest.modes) {
  const patchPath = join(benchRoot, mode.patch)
  if (!existsSync(patchPath)) {
    console.error(`[FAIL] Missing patch file for mode ${mode.id}: ${mode.patch}`)
    failed += 1
  }
}

const observerEntry = join(benchRoot, 'observer', 'index.js')
if (!existsSync(observerEntry)) {
  console.error('[FAIL] Missing observer plugin entry bench/observer/index.js')
  failed += 1
}

console.log(`SuperMax Benchmark Self-Test (${manifest.tasks.length} tasks, ${manifest.modes.length} modes, ${Object.keys(manifest.presets).length} presets):`)
for (const task of manifest.tasks) {
  const promptPath = join(benchRoot, task.dir, 'prompt.md')
  const scorePath = join(benchRoot, task.dir, 'score.py')
  if (!existsSync(promptPath) || !existsSync(scorePath)) {
    console.error(`  [FAIL] ${task.id}: missing prompt.md or score.py`)
    failed += 1
    continue
  }
  try {
    const res = runTaskSelfTest(scorePath)
    const ladder = Array.isArray(res.ladder) ? res.ladder.map((n) => Number(n).toFixed(2)).join(' -> ') : ''
    console.log(`  [PASS] ${task.id.padEnd(22)} (${task.domain.padEnd(16)}) ladder: ${ladder}`)
  } catch (err) {
    console.error(`  [FAIL] ${task.id}: ${err?.message ?? err}`)
    failed += 1
  }
}

if (failed > 0) {
  console.error(`bench:selftest failed with ${failed} error(s).`)
  process.exit(1)
}
console.log('bench:selftest ok (0 LLM tokens consumed).')

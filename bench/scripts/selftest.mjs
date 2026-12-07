#!/usr/bin/env node
/**
 * Offline self-test for SuperMax benchmark & disjoint evolution suites:
 *   - Validates `bench/manifest.json` (12 held-out tasks, 5 modes) & `bench/evo-manifest.json` (3 disjoint RSI tasks)
 *   - Enforces ModularRSI benchmark-disjointness (zero task ID or directory overlap between evo and held-out suites)
 *   - Runs `--self-test` on all 15 deterministic Python scorers (`score.py`)
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runTaskSelfTest } from '../lib/scorer.mjs'

const benchRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(benchRoot, 'manifest.json'), 'utf8'))
const evoManifestPath = join(benchRoot, 'evo-manifest.json')
const evoManifest = existsSync(evoManifestPath) ? JSON.parse(readFileSync(evoManifestPath, 'utf8')) : { tasks: [] }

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

// Verify strict disjointness between evolution tasks and held-out evaluation tasks (ModularRSI principle)
const heldOutIds = new Set(manifest.tasks.map((t) => t.id))
const heldOutDirs = new Set(manifest.tasks.map((t) => t.dir))
for (const et of evoManifest.tasks ?? []) {
  if (heldOutIds.has(et.id) || heldOutDirs.has(et.dir)) {
    console.error(`[FAIL] Disjointness violation: evolution task ${et.id} (${et.dir}) overlaps held-out benchmark!`)
    failed += 1
  }
}

console.log(
  `SuperMax Held-Out Benchmark Self-Test (${manifest.tasks.length} tasks, ${manifest.modes.length} modes, ${Object.keys(manifest.presets).length} presets):`,
)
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
    console.log(`  [PASS] ${task.id.padEnd(24)} (${task.domain.padEnd(16)}) ladder: ${ladder}`)
  } catch (err) {
    console.error(`  [FAIL] ${task.id}: ${err?.message ?? err}`)
    failed += 1
  }
}

if ((evoManifest.tasks ?? []).length > 0) {
  console.log(`\nRoute A Disjoint Evolution Suite Self-Test (${evoManifest.tasks.length} tasks):`)
  for (const task of evoManifest.tasks) {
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
      console.log(`  [PASS] ${task.id.padEnd(24)} (${task.domain.padEnd(16)}) ladder: ${ladder}`)
    } catch (err) {
      console.error(`  [FAIL] ${task.id}: ${err?.message ?? err}`)
      failed += 1
    }
  }
}

if (failed > 0) {
  console.error(`bench:selftest failed with ${failed} error(s).`)
  process.exit(1)
}
const totalScorers = manifest.tasks.length + (evoManifest.tasks?.length ?? 0)
console.log(`bench:selftest ok (${totalScorers}/${totalScorers} deterministic scorers verified, 0 LLM tokens consumed).`)

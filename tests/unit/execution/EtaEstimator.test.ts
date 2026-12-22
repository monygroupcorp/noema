// EtaEstimator — "an ETA derived from recent run timings" (first-image-honest-wait), the
// per-modus history cache shared by the web SSE path and Telegram's /status.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EtaEstimator } from '../../../src/execution/etaEstimator.js'
import { MemoryActorum } from '../../../src/execution/MemoryActorum.js'
import { MIN_ETA_SAMPLES } from '../../../src/execution/progressus.js'
import type { Actum } from '../../../src/types/actum.js'
import type { Progressus } from '../../../src/types/progressus.js'

function completedActum(id: string, modusId: string, phaseDurations: Record<string, number>, completum: Date): Actum {
  return {
    id, modusId, modusVersiono: '1.0.0', impetus: 100n, signaConsumed: [], aditus: {},
    status: 'completus', expirat: new Date(Date.now() + 60_000), inceptum: new Date(0),
    completum, phaseDurations,
  }
}

test('estimate: fewer than MIN_ETA_SAMPLES recent completed runs → no estimate', async () => {
  const actorum = new MemoryActorum()
  for (let i = 0; i < MIN_ETA_SAMPLES - 1; i++) {
    await actorum.create(completedActum(`d${i}`, 'm.flux', { executing: 10_000 }, new Date(i)))
  }
  const eta = new EtaEstimator(actorum)
  assert.equal(await eta.estimate('m.flux', 'executing', [], new Date()), undefined)
})

test('estimate: enough recent completed runs → a calibrated, non-negative estimate', async () => {
  const actorum = new MemoryActorum()
  for (let i = 0; i < MIN_ETA_SAMPLES; i++) {
    await actorum.create(completedActum(`d${i}`, 'm.flux', { executing: 10_000 }, new Date(i)))
  }
  const eta = new EtaEstimator(actorum)
  const result = await eta.estimate('m.flux', 'executing', [], new Date())
  assert.ok(result !== undefined && result <= 10_000 && result >= 0)
})

test('estimate: a terminal phase has no ETA', async () => {
  const actorum = new MemoryActorum()
  for (let i = 0; i < MIN_ETA_SAMPLES; i++) {
    await actorum.create(completedActum(`d${i}`, 'm.flux', { executing: 10_000 }, new Date(i)))
  }
  const eta = new EtaEstimator(actorum)
  assert.equal(await eta.estimate('m.flux', 'done', [], new Date()), undefined)
})

test('estimate: elapsed time in the current phase is subtracted from the average', async () => {
  const actorum = new MemoryActorum()
  for (let i = 0; i < MIN_ETA_SAMPLES; i++) {
    await actorum.create(completedActum(`d${i}`, 'm.flux', { executing: 10_000 }, new Date(i)))
  }
  const eta = new EtaEstimator(actorum)
  const now = new Date(10_000)
  const timeline: Progressus[] = [{ phase: 'executing', at: new Date(4_000) }]
  const result = await eta.estimate('m.flux', 'executing', timeline, now)
  // 6s already elapsed in `executing` (now - 4000) out of a 10s average → ~4s left.
  assert.ok(result !== undefined && result <= 4_000 + 1, `expected ~4000ms left, got ${result}`)
})

test('estimate: a different modus has its own history — no cross-contamination', async () => {
  const actorum = new MemoryActorum()
  for (let i = 0; i < MIN_ETA_SAMPLES; i++) {
    await actorum.create(completedActum(`fast${i}`, 'm.fast', { executing: 1_000 }, new Date(i)))
  }
  const eta = new EtaEstimator(actorum)
  // m.slow has no history at all — no estimate, not m.fast's.
  assert.equal(await eta.estimate('m.slow', 'executing', [], new Date()), undefined)
})

test('estimate: a store with no findRecentCompleted at all → no estimate, never throws', async () => {
  const bareStore = { findRecentCompleted: undefined }
  const eta = new EtaEstimator(bareStore as unknown as MemoryActorum)
  assert.equal(await eta.estimate('m.flux', 'executing', [], new Date()), undefined)
})

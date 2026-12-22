// Progressus core: phaseKey + rollupPhaseDurations.
// Durations come from transition timestamps (NOT per-tick progress); consecutive
// same-key reports accumulate; the terminal report contributes nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Progressus, PhaseDurations } from '../../../src/types/progressus.js'
import {
  phaseKey, rollupPhaseDurations, executioFromPhaseDurations,
  STAGE_LABELS, phaseToStage, PHASE_ORDER, MIN_ETA_SAMPLES,
  averagePhaseMs, estimateEtaMs, phaseStartedAt,
} from '../../../src/execution/progressus.js'

const at = (ms: number): Date => new Date(1_700_000_000_000 + ms)

// ── phaseKey ─────────────────────────────────────────────────────────────────

test('phaseKey: bare phase has no target suffix', () => {
  assert.equal(phaseKey({ phase: 'provisioning' }), 'provisioning')
})

test('phaseKey: target appends as phase/target', () => {
  assert.equal(phaseKey({ phase: 'downloading', target: 'model' }), 'downloading/model')
  assert.equal(phaseKey({ phase: 'loading', target: 'vram' }), 'loading/vram')
})

// ── rollupPhaseDurations ───────────────────────────────────────────────────────

test('rollup: empty / single-report timelines yield no durations', () => {
  assert.deepEqual(rollupPhaseDurations([]), {})
  assert.deepEqual(rollupPhaseDurations([{ phase: 'queued', at: at(0) }]), {})
})

test('rollup: each segment runs until the next report; terminal contributes nothing', () => {
  const timeline: Progressus[] = [
    { phase: 'provisioning', at: at(0) },
    { phase: 'pulling', target: 'fundamentum', at: at(1000) },
    { phase: 'downloading', target: 'model', at: at(4000) },
    { phase: 'loading', target: 'vram', at: at(4500) },
    { phase: 'executing', at: at(5000) },
    { phase: 'done', at: at(9000) },
  ]
  assert.deepEqual(rollupPhaseDurations(timeline), {
    provisioning: 1000,
    'pulling/fundamentum': 3000,
    'downloading/model': 500,
    'loading/vram': 500,
    executing: 4000,
    // 'done' is terminal — no successor, no duration.
  })
})

test('rollup: same (phase,target) across coalesced reports accumulates total dwell', () => {
  // Two executing reports (e.g. a progress checkpoint + a message) between loading and done.
  const timeline: Progressus[] = [
    { phase: 'loading', target: 'vram', at: at(0) },
    { phase: 'executing', at: at(1000) },
    { phase: 'executing', message: 'sampler step', at: at(3000) },
    { phase: 'done', at: at(6000) },
  ]
  const durations = rollupPhaseDurations(timeline)
  assert.equal(durations['loading/vram'], 1000)
  assert.equal(durations.executing, 5000) // (3000-1000) + (6000-3000)
})

// ── stage vocabulary (first-image-honest-wait) ─────────────────────────────────

test('phaseToStage: every phase lands in [0, STAGE_LABELS.length]', () => {
  for (const phase of [...PHASE_ORDER, 'cancelling', 'done', 'failed'] as const) {
    const idx = phaseToStage(phase)
    assert.ok(idx >= 0 && idx <= STAGE_LABELS.length, `${phase} → ${idx}`)
  }
  assert.equal(phaseToStage('queued'), 0)
  assert.equal(phaseToStage('executing'), 2)
  assert.equal(phaseToStage('done'), 5)
})

// ── averagePhaseMs / estimateEtaMs / phaseStartedAt (first-image-honest-wait) ──

test('averagePhaseMs: averages each phase only across the runs that actually visited it', () => {
  const histories: PhaseDurations[] = [
    { provisioning: 1000, executing: 4000 },
    { provisioning: 3000, executing: 2000 },
    { executing: 3000 }, // no provisioning — a warm-pod run that skipped the hunt
  ]
  const avg = averagePhaseMs(histories)
  assert.equal(avg.provisioning, 2000, 'averaged over the 2 runs that had it, not diluted by the 3rd')
  assert.equal(avg.executing, 3000)
  assert.equal(avg.loading, undefined, 'a phase no run ever reported stays absent, not zero')
})

test('estimateEtaMs: below MIN_ETA_SAMPLES, no estimate at all — honest silence over a guess', () => {
  const avg = averagePhaseMs([{ executing: 10_000 }, { executing: 10_000 }])
  assert.equal(estimateEtaMs(avg, 'executing', 0, MIN_ETA_SAMPLES - 1), undefined)
})

test('estimateEtaMs: sums the rest of the current phase plus every later phase in PHASE_ORDER', () => {
  const avg = averagePhaseMs([
    { provisioning: 1000, executing: 4000, uploading: 500 },
    { provisioning: 1000, executing: 4000, uploading: 500 },
    { provisioning: 1000, executing: 4000, uploading: 500 },
  ])
  // Mid-way through executing (2000 of 4000 average elapsed) + the full uploading average.
  assert.equal(estimateEtaMs(avg, 'executing', 2000, 3), 2000 + 500)
  // A phase already past its average reads as "any moment" (0), never negative.
  assert.equal(estimateEtaMs(avg, 'executing', 9999, 3), 0 + 500)
  // An earlier phase's own average is unaffected by requesting a later one.
  assert.equal(estimateEtaMs(avg, 'provisioning', 0, 3), 1000 + 4000 + 500)
})

test('estimateEtaMs: a terminal/unordered phase has no ETA', () => {
  const avg = averagePhaseMs([{ executing: 1000 }, { executing: 1000 }, { executing: 1000 }])
  assert.equal(estimateEtaMs(avg, 'done', 0, 3), undefined)
  assert.equal(estimateEtaMs(avg, 'cancelling', 0, 3), undefined)
})

test('phaseStartedAt: finds the start of the CURRENT contiguous run of the phase', () => {
  const at = (ms: number): Date => new Date(1000 + ms)
  const timeline: Progressus[] = [
    { phase: 'provisioning', at: at(0) },
    { phase: 'executing', at: at(1000) },
    { phase: 'executing', message: 'checkpoint', at: at(3000) },
  ]
  assert.deepEqual(phaseStartedAt(timeline, 'executing', at(5000)), at(1000))
  // A phase that opens with the incoming report (not yet on the timeline) started now.
  assert.deepEqual(phaseStartedAt(timeline, 'uploading', at(5000)), at(5000))
  assert.deepEqual(phaseStartedAt([], 'queued', at(0)), at(0))
})

test('rollup: download-of-model and download-of-dataset measure apart (target axis)', () => {
  const timeline: Progressus[] = [
    { phase: 'downloading', target: 'model', at: at(0) },
    { phase: 'downloading', target: 'dataset', at: at(2000) },
    { phase: 'executing', at: at(5000) },
    { phase: 'done', at: at(5001) },
  ]
  const durations = rollupPhaseDurations(timeline)
  assert.equal(durations['downloading/model'], 2000)
  assert.equal(durations['downloading/dataset'], 3000)
})

test('rollup: out-of-order timestamps are skipped, not counted negative', () => {
  const timeline: Progressus[] = [
    { phase: 'executing', at: at(5000) },
    { phase: 'uploading', at: at(2000) }, // clock skew — earlier than predecessor
    { phase: 'done', at: at(8000) },
  ]
  const durations = rollupPhaseDurations(timeline)
  assert.ok(!('executing' in durations)) // negative segment skipped
  assert.equal(durations.uploading, 6000)
})

// ── executioFromPhaseDurations (#6d) ───────────────────────────────────────────

test('executio derive: maps provisioning/downloading/executing dwell onto telemetry fields', () => {
  assert.deepEqual(executioFromPhaseDurations({
    provisioning: 3000,
    'pulling/fundamentum': 1000,   // no executio field — ignored
    'downloading/model': 4000,
    'loading/vram': 500,           // no executio field — ignored
    executing: 9000,
    'uploading/output': 200,       // no executio field — ignored
  }), { provisionMs: 3000, downloadMs: 4000, executionMs: 9000 })
})

test('executio derive: every downloading/* target sums into one downloadMs', () => {
  assert.deepEqual(executioFromPhaseDurations({
    'downloading/model': 4000,
    'downloading/lora': 1000,
    'downloading/dataset': 500,
  }), { downloadMs: 5500 })
})

test('executio derive: bare-phase keys (no target) fold in too', () => {
  assert.deepEqual(executioFromPhaseDurations({ downloading: 2000, executing: 3000 }),
    { downloadMs: 2000, executionMs: 3000 })
})

test('executio derive: undefined / empty / unmapped-only yields no fields', () => {
  assert.deepEqual(executioFromPhaseDurations(undefined), {})
  assert.deepEqual(executioFromPhaseDurations({}), {})
  assert.deepEqual(executioFromPhaseDurations({ 'loading/vram': 500, queued: 100 }), {})
})

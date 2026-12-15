import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bucketByDay,
  funnelCounts,
  sumUsdFmvMicro,
  refundRate,
  marginUsd,
  runSuccessRate,
  latencyPercentiles,
  activeRecency,
} from '../../../scripts/report-metrics.js'

test('bucketByDay: groups timestamps by UTC day, ignoring time-of-day', () => {
  const out = bucketByDay(['2026-11-01T01:00:00Z', '2026-11-01T23:00:00Z', '2026-11-02T00:00:00Z'])
  assert.deepEqual(out, { '2026-11-01': 2, '2026-11-02': 1 })
})

test('bucketByDay: empty input gives an empty report, not an error', () => {
  assert.deepEqual(bucketByDay([]), {})
})

test('funnelCounts: dedupes repeated anima ids within each stage before computing rates', () => {
  const out = funnelCounts(['a', 'a', 'b', 'c'], ['a', 'b'], ['a'])
  assert.equal(out.signups, 3)
  assert.equal(out.paid, 2)
  assert.equal(out.ran, 1)
  assert.equal(out.signupToPaidPct, (2 / 3) * 100)
  assert.equal(out.paidToRanPct, 50)
})

test('funnelCounts: zero signups does not divide by zero', () => {
  const out = funnelCounts([], [], [])
  assert.equal(out.signupToPaidPct, 0)
  assert.equal(out.paidToRanPct, 0)
})

test('sumUsdFmvMicro: sums decimal-string micro-USD bigints exactly, no float drift', () => {
  const sum = sumUsdFmvMicro([{ usdFmv: '1000000' }, { usdFmv: '2500000' }])
  assert.equal(sum, 3500000n)
})

test('refundRate: counts reversal contra-rows separately from originals', () => {
  const docs = [{ reversalOf: undefined }, { reversalOf: undefined }, { reversalOf: 'orig-1' }]
  const out = refundRate(docs)
  assert.equal(out.originals, 2)
  assert.equal(out.reversals, 1)
  assert.equal(out.ratePct, 50)
})

test('refundRate: zero originals does not divide by zero', () => {
  assert.equal(refundRate([]).ratePct, 0)
})

test('marginUsd: converts impetus points to USD at the fixed $0.000337/pt rate and nets infra cost', () => {
  // 1_000_000 impetus points = $337.00; infra cost $50 -> margin $287.00
  const out = marginUsd([{ impetus: '1000000', costUsd: 50 }])
  assert.equal(out.creditsUsdEquiv, 337)
  assert.equal(out.infraCostUsd, 50)
  assert.equal(out.marginUsd, 287)
})

test('marginUsd: missing costUsd (no pod telemetry) contributes zero, not a skip', () => {
  const out = marginUsd([{ impetus: '1000000' }])
  assert.equal(out.infraCostUsd, 0)
})

test('runSuccessRate: completed vs failed over terminal events only', () => {
  const out = runSuccessRate([{ status: 'completed' }, { status: 'completed' }, { status: 'failed' }])
  assert.equal(out.completed, 2)
  assert.equal(out.failed, 1)
  assert.equal(out.successRatePct, (2 / 3) * 100)
})

test('runSuccessRate: no terminal events reads as 100%, not NaN', () => {
  assert.equal(runSuccessRate([]).successRatePct, 100)
})

test('latencyPercentiles: nearest-rank p50/p95 over a known distribution', () => {
  const durations = Array.from({ length: 100 }, (_, i) => i + 1) // 1..100
  const out = latencyPercentiles(durations)
  assert.equal(out.p50, 50)
  assert.equal(out.p95, 95)
})

test('latencyPercentiles: empty input gives zeros, not an exception', () => {
  assert.deepEqual(latencyPercentiles([]), { p50: 0, p95: 0 })
})

test('activeRecency: buckets last-seen timestamps into 1d/7d/30d windows (inclusive, non-overlap-exclusive counts)', () => {
  const now = new Date('2026-11-19T00:00:00Z')
  const visum = [
    new Date('2026-11-19T00:00:00Z').toISOString(), // 0d ago -> in all three
    new Date('2026-11-15T00:00:00Z').toISOString(), // 4d ago -> 7d + 30d only
    new Date('2026-10-25T00:00:00Z').toISOString(), // 25d ago -> 30d only
    new Date('2026-01-01T00:00:00Z').toISOString(), // long gone -> none
  ]
  const out = activeRecency(visum, now)
  assert.equal(out.d1, 1)
  assert.equal(out.d7, 2)
  assert.equal(out.d30, 3)
})

test('activeRecency: a future timestamp (clock skew) is not counted as negative-age activity', () => {
  const now = new Date('2026-11-19T00:00:00Z')
  const out = activeRecency([new Date('2026-11-20T00:00:00Z').toISOString()], now)
  assert.equal(out.d1, 0)
})

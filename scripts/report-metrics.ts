#!/usr/bin/env -S npx tsx
// =============================================================================
// report-metrics — funnel, revenue and reliability, read off the crystal's own stores
// =============================================================================
//
// Computes the subset of docs/reference/metrics.md that is RECORDED and cheap to roll up in
// one pass: signups, the signup -> first-paid -> first-run funnel, gross USD revenue + refund
// rate, credits-spent-vs-infra-cost margin, run success rate + latency percentiles, and
// last-seen recency buckets (the churn/retention signal).
//
// READ-ONLY. Every query below is a find()/aggregate(). Nothing is written, nothing is
// deleted. Connects only to the Mongo URI/DB the caller supplies — never hardcoded, never
// run against production by this script itself.
//
// Usage:
//     MONGODB_URI=... DB_NAME=... npx tsx scripts/report-metrics.ts [--since-days 30] [--json]
//     ./scripts/run-with-env.sh npx tsx scripts/report-metrics.ts     # from .env
//
// Env: MONGODB_URI (required), DB_NAME (required).
// =============================================================================

import { MongoClient, type Document } from 'mongodb'

const IMPETUS_USD_PER_POINT = 0.000337 // actum.ts: 1 impetus point = $0.000337

// ── Pure computation (no DB — these are what the hermetic test exercises) ───────────────────

/** Buckets a list of timestamps into YYYY-MM-DD day counts, UTC. */
export function bucketByDay(dates: Array<Date | string>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const d of dates) {
    const day = new Date(d).toISOString().slice(0, 10)
    out[day] = (out[day] ?? 0) + 1
  }
  return out
}

/**
 * Signup -> first-paid -> first-run funnel, given three animaId sets already resolved to
 * "first occurrence per anima" by the caller (a dedup the Mongo layer does via distinct/group).
 */
export function funnelCounts(signupAnimaIds: string[], paidAnimaIds: string[], ranAnimaIds: string[]): {
  signups: number
  paid: number
  ran: number
  signupToPaidPct: number
  paidToRanPct: number
} {
  const signups = new Set(signupAnimaIds).size
  const paid = new Set(paidAnimaIds).size
  const ran = new Set(ranAnimaIds).size
  return {
    signups,
    paid,
    ran,
    signupToPaidPct: signups === 0 ? 0 : (paid / signups) * 100,
    paidToRanPct: paid === 0 ? 0 : (ran / paid) * 100,
  }
}

/** Sums `reditus.usdFmv` (micro-USD, stored as a decimal string) over whatever rows the caller
 *  already windowed — a plain reduce, same bigint convention `MongoRedituum` uses. */
export function sumUsdFmvMicro(reditusDocs: Array<{ usdFmv: string | bigint }>): bigint {
  return reditusDocs.reduce((sum, d) => sum + BigInt(d.usdFmv), 0n)
}

/** Refund/chargeback rate: reversal contra-rows (`reversalOf` set) over original rows. */
export function refundRate(reditusDocs: Array<{ reversalOf?: string }>): {
  originals: number
  reversals: number
  ratePct: number
} {
  const reversals = reditusDocs.filter(d => d.reversalOf !== undefined).length
  const originals = reditusDocs.length - reversals
  return { originals, reversals, ratePct: originals === 0 ? 0 : (reversals / originals) * 100 }
}

/** Credits spent (converted to USD at the fixed impetus rate) vs. metered infra cost — the
 *  margin tile. `impetus` is a decimal-string bigint (wide_events convention); `costUsd` is a
 *  plain number, absent when a cursor reported no pod telemetry. */
export function marginUsd(wideEvents: Array<{ impetus: string; costUsd?: number }>): {
  creditsUsdEquiv: number
  infraCostUsd: number
  marginUsd: number
} {
  let impetusPoints = 0n
  let infraCostUsd = 0
  for (const e of wideEvents) {
    impetusPoints += BigInt(e.impetus || '0')
    infraCostUsd += e.costUsd ?? 0
  }
  const creditsUsdEquiv = Number(impetusPoints) * IMPETUS_USD_PER_POINT
  return { creditsUsdEquiv, infraCostUsd, marginUsd: creditsUsdEquiv - infraCostUsd }
}

/** Run success rate over a window of terminal wide_events — see metrics.md's terminal-state
 *  caveat: a run stuck in nascens/agens is counted by neither bucket until the expiry reaper
 *  sweeps it, so this undercounts failures mid-sweep, never overcounts them. */
export function runSuccessRate(wideEvents: Array<{ status: 'completed' | 'failed' }>): {
  completed: number
  failed: number
  successRatePct: number
} {
  const completed = wideEvents.filter(e => e.status === 'completed').length
  const failed = wideEvents.filter(e => e.status === 'failed').length
  const total = completed + failed
  return { completed, failed, successRatePct: total === 0 ? 100 : (completed / total) * 100 }
}

/** p50/p95 of a duration list (sorted ascending), nearest-rank method. Empty input -> zeros. */
export function latencyPercentiles(durationsMs: number[]): { p50: number; p95: number } {
  if (durationsMs.length === 0) return { p50: 0, p95: 0 }
  const sorted = [...durationsMs].sort((a, b) => a - b)
  const at = (pct: number): number => sorted[Math.min(sorted.length - 1, Math.ceil((pct / 100) * sorted.length) - 1)]
  return { p50: at(50), p95: at(95) }
}

/** Active-user recency buckets (1d/7d/30d) from a list of last-seen (`persona.visum`) timestamps,
 *  one per anima (the caller takes the max `visum` across that anima's personae first). */
export function activeRecency(visumDates: Array<Date | string>, now: Date): { d1: number; d7: number; d30: number } {
  const ms = visumDates.map(d => now.getTime() - new Date(d).getTime())
  const within = (days: number): number => ms.filter(delta => delta >= 0 && delta <= days * 86_400_000).length
  return { d1: within(1), d7: within(7), d30: within(30) }
}

// ── Mongo wiring (real usage — not exercised by the hermetic test) ──────────────────────────

export async function run(argv: string[]): Promise<number> {
  const uri = process.env.MONGODB_URI
  const dbName = process.env.DB_NAME
  if (!uri || !dbName) {
    console.error('report-metrics: MONGODB_URI and DB_NAME are required (read-only; nothing is written)')
    return 2
  }
  const sinceIdx = argv.indexOf('--since-days')
  const sinceDays = sinceIdx >= 0 ? Number(argv[sinceIdx + 1]) : 30
  const json = argv.includes('--json')

  const now = new Date()
  const since = new Date(now.getTime() - sinceDays * 86_400_000)

  const client = new MongoClient(uri)
  try {
    await client.connect()
    const db = client.db(dbName)

    const [animae, signaPurchases, wideEventsWindow, reditusWindow, personae] = await Promise.all([
      db.collection('animae').find({ natum: { $gte: since } }, { projection: { id: 1, natum: 1 } }).toArray(),
      db.collection('signa').find({ auctor: 'stripe:purchase', natum: { $gte: since } }, { projection: { animaId: 1, natum: 1 } }).toArray(),
      db.collection('wide_events').find({ ts: { $gte: since.toISOString() } }).toArray(),
      db.collection('reditus').find({ natum: { $gte: since } }, { projection: { usdFmv: 1, reversalOf: 1 } }).toArray(),
      db.collection('personae').find({}, { projection: { visum: 1, animaIds: 1 } }).toArray(),
    ])

    const ranAnimaIds = (wideEventsWindow as Document[])
      .filter(e => e.event === 'actum.complete' && typeof e.animaId === 'string')
      .map(e => e.animaId as string)

    const funnel = funnelCounts(
      (animae as Document[]).map(a => String(a.id)),
      (signaPurchases as Document[]).filter(s => s.animaId).map(s => s.animaId as string),
      ranAnimaIds,
    )
    const revenueMicro = sumUsdFmvMicro((reditusWindow as Document[]) as Array<{ usdFmv: string }>)
    const refunds = refundRate((reditusWindow as Document[]) as Array<{ reversalOf?: string }>)
    const margin = marginUsd((wideEventsWindow as Document[]) as Array<{ impetus: string; costUsd?: number }>)
    const success = runSuccessRate((wideEventsWindow as Document[]) as Array<{ status: 'completed' | 'failed' }>)
    const latency = latencyPercentiles((wideEventsWindow as Document[]).map(e => Number(e.durationMs ?? 0)))
    // One recency row per anima: the max visum across that anima's personae.
    const lastSeenByAnima = new Map<string, number>()
    for (const p of personae as Document[]) {
      const ts = new Date(p.visum as string | Date).getTime()
      for (const animaId of (p.animaIds as string[] | undefined) ?? []) {
        lastSeenByAnima.set(animaId, Math.max(lastSeenByAnima.get(animaId) ?? 0, ts))
      }
    }
    const recency = activeRecency([...lastSeenByAnima.values()].map(ts => new Date(ts)), now)

    const report = {
      windowDays: sinceDays,
      signups: bucketByDay((animae as Document[]).map(a => a.natum as Date)),
      funnel,
      grossUsdRevenue: Number(revenueMicro) / 1_000_000,
      refunds,
      margin,
      runSuccess: success,
      runLatencyMs: latency,
      activeUsers: recency,
    }

    if (json) {
      console.log(JSON.stringify(report, null, 2))
      return 0
    }

    console.log(`=== Metrics report — trailing ${sinceDays}d ===`)
    console.log('\n-- Funnel --')
    console.log(`  signups             : ${funnel.signups}`)
    console.log(`  first-paid (distinct anima) : ${funnel.paid}  (${funnel.signupToPaidPct.toFixed(1)}% of signups)`)
    console.log(`  first-run  (distinct anima) : ${funnel.ran}  (${funnel.paidToRanPct.toFixed(1)}% of first-paid)`)
    console.log('\n-- Revenue --')
    console.log(`  gross USD revenue   : $${report.grossUsdRevenue.toFixed(2)}`)
    console.log(`  refund rate         : ${refunds.ratePct.toFixed(2)}%  (${refunds.reversals}/${refunds.originals})`)
    console.log(`  credits spent (USD eq.) : $${margin.creditsUsdEquiv.toFixed(2)}`)
    console.log(`  infra cost (USD)    : $${margin.infraCostUsd.toFixed(2)}`)
    console.log(`  margin (USD)        : $${margin.marginUsd.toFixed(2)}`)
    console.log('\n-- Reliability --')
    console.log(`  run success rate    : ${success.successRatePct.toFixed(1)}%  (${success.completed} ok / ${success.failed} failed)`)
    console.log(`  run latency p50/p95 : ${latency.p50}ms / ${latency.p95}ms`)
    console.log('\n-- Retention --')
    console.log(`  active users 1d/7d/30d : ${recency.d1} / ${recency.d7} / ${recency.d30}`)
    return 0
  } finally {
    await client.close().catch(() => undefined)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run(process.argv.slice(2)).then(code => { process.exitCode = code }, err => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
}

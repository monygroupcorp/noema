#!/usr/bin/env -S npx tsx
// =============================================================================
// report-failures — every distinct failure class in production's run log
// =============================================================================
//
// READ-ONLY. One find() against `wide_events` (the same collection `report-metrics.ts`
// already reads, populated by `analyticsListener`'s persist-on-`actum.fail`). Nothing is
// written, nothing is deleted. Connects only to the Mongo URI/DB the caller supplies.
//
// Classifies each failed run's recorded `message` through `retryVerdict.ts`'s
// FAILURE_MODES table (`failureClass`) — the SAME table `ActumCompletor.fail()`'s
// operator alert and the retry decision already read. A report that classified by a
// parallel regex list could drift from what the platform actually does; this cannot.
//
// Usage:
//     MONGODB_URI=... DB_NAME=... npx tsx scripts/report-failures.ts [--since-days 90] [--json]
//     ./scripts/run-with-env.sh npx tsx scripts/report-failures.ts --since-days 90
//
// With `--against docs/ops/failure-modes.md`, every class this prints is checked against
// that doc's catalog (one `## <class> — fixed|answered` heading per class). A class the
// catalog does not name exits non-zero — the gap-closing half of the goal: the report
// cannot go quiet about a failure mode nobody has written an answer for yet.
//
// Env: MONGODB_URI (required), DB_NAME (or MONGO_DB_NAME) (required).
// =============================================================================

import { MongoClient, type Document } from 'mongodb'
import { readFileSync } from 'node:fs'
import { failureClass } from '../src/lib/retryVerdict.js'

// ── Pure computation (no DB — these are what the hermetic test exercises) ───────────────────

export interface FailureClassCount {
  errorClass:    string
  count:         number
  sampleMessage: string
}

/** Groups failed wide-event docs by `failureClass(message)` — the SAME table the operator
 *  alert and the retry decision read. Sorted most-frequent first, then by name, so the report
 *  reads the same way twice given the same input. */
export function classifyFailures(docs: Array<{ message?: string }>): FailureClassCount[] {
  const byClass = new Map<string, { count: number; sampleMessage: string }>()
  for (const d of docs) {
    const message = d.message ?? ''
    const cls = failureClass(message)
    const entry = byClass.get(cls)
    if (entry) entry.count += 1
    else byClass.set(cls, { count: 1, sampleMessage: message })
  }
  return [...byClass.entries()]
    .map(([errorClass, v]) => ({ errorClass, ...v }))
    .sort((a, b) => b.count - a.count || a.errorClass.localeCompare(b.errorClass))
}

export interface CatalogEntry {
  status: 'fixed' | 'answered'
  pr?:    string
}

/**
 * Parses `docs/ops/failure-modes.md`'s catalog: one `## <class-nomen> — fixed (#123)` or
 * `## <class-nomen> — answered` heading per entry (body prose below each is this doc's, not
 * this parser's — only the heading is a contract). `<class-nomen>` is exactly a
 * `retryVerdict.ts` `nomen` (or `'unclassified'`/`'ipless-host'`, `failureClass`'s two
 * non-table answers), so a class this report prints is found here by the identical string.
 */
export function parseFailureModesCatalog(markdown: string): Record<string, CatalogEntry> {
  const catalog: Record<string, CatalogEntry> = {}
  const headingRe = /^##\s+([a-z0-9][a-z0-9-]*)\s+—\s+(fixed|answered)\b(?:\s*\(#(\d+)\))?/gm
  let m: RegExpExecArray | null
  while ((m = headingRe.exec(markdown)) !== null) {
    const [, nomen, status, pr] = m
    catalog[nomen] = { status: status as 'fixed' | 'answered', ...(pr ? { pr } : {}) }
  }
  return catalog
}

/** Classes this window printed that the catalog does not name at all — sorted, for a stable
 *  exit-code check and a stable error message. */
export function unlistedClasses(counts: FailureClassCount[], catalog: Record<string, CatalogEntry>): string[] {
  return counts.map(c => c.errorClass).filter(cls => !(cls in catalog)).sort()
}

// ── Mongo wiring (real usage — not exercised by the hermetic test) ──────────────────────────

export async function run(argv: string[]): Promise<number> {
  const uri = process.env.MONGODB_URI
  const dbName = process.env.DB_NAME ?? process.env.MONGO_DB_NAME
  if (!uri || !dbName) {
    console.error('report-failures: MONGODB_URI and DB_NAME (or MONGO_DB_NAME) are required (read-only; nothing is written)')
    return 2
  }
  const sinceIdx = argv.indexOf('--since-days')
  const sinceDays = sinceIdx >= 0 ? Number(argv[sinceIdx + 1]) : 90
  const againstIdx = argv.indexOf('--against')
  const againstPath = againstIdx >= 0 ? argv[againstIdx + 1] : undefined
  const json = argv.includes('--json')

  const since = new Date(Date.now() - sinceDays * 86_400_000)

  const client = new MongoClient(uri)
  try {
    await client.connect()
    const db = client.db(dbName)
    const docs = await db.collection('wide_events')
      .find(
        { status: 'failed', ts: { $gte: since.toISOString() } },
        { projection: { message: 1, actumId: 1, modusId: 1 } },
      )
      .toArray()

    const counts = classifyFailures((docs as Document[]) as Array<{ message?: string }>)

    let missing: string[] = []
    if (againstPath) {
      const catalog = parseFailureModesCatalog(readFileSync(againstPath, 'utf8'))
      missing = unlistedClasses(counts, catalog)
    }
    const exitCode = missing.length > 0 ? 1 : 0

    if (json) {
      console.log(JSON.stringify({ windowDays: sinceDays, totalFailed: docs.length, classes: counts, unlisted: missing }, null, 2))
      return exitCode
    }

    console.log(`=== Failure classes — trailing ${sinceDays}d (${docs.length} failed runs) ===`)
    for (const c of counts) {
      const flag = missing.includes(c.errorClass) ? '  [NOT IN CATALOG]' : ''
      console.log(`  ${c.errorClass.padEnd(24)} ${String(c.count).padStart(6)}   e.g. ${c.sampleMessage.slice(0, 80)}${flag}`)
    }
    if (againstPath) {
      console.log(missing.length
        ? `\n${missing.length} class(es) have no entry in ${againstPath}: ${missing.join(', ')}`
        : `\nEvery failure class in this window has an entry in ${againstPath}.`)
    }
    return exitCode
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

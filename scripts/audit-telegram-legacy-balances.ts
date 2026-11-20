#!/usr/bin/env -S npx tsx
// =============================================================================
// audit-telegram-legacy-balances — reconcile Telegram personae's spendable
// balance against the legacy credit-ledger sum for the same Telegram id
// (noema/telegram-legacy-balances-reconciled)
// =============================================================================
//
// Origin: the 2026-10-25 Telegram usability walk (deliverable 2026-10-25-lprglj)
// found 4 Telegram users refused for funds (balances 0, 0, 9, 66 against a 900
// price) and could not tell, from that seat, whether those balances were a
// migration defect or a resolver-created fresh account. This is that read.
//
// For every Telegram Persona: the CURRENT spendable balance is Σ valid Signum
// valor for its `activeAnimaId` — the exact identity `TelegramIdentityResolver`
// hands the bot (src/index.ts) and the exact query `MongoSignorum.balance` runs.
// That is compared against the Σ CONFIRMED credit_ledger.points_remaining>0 the
// pure migration transform (`legacyToCrystalAccount`) attributes to the matching
// legacy `userCore` row (joined by `platformIdentities.telegram`).
//
// Every mismatch is classified by cause, using the migration's own terminal
// record (`migration_accounts_done`) plus whether a migrated twin Anima
// (one carrying `legacyMasterAccountId`) exists but is NOT the persona's
// active identity:
//
//   orphaned-migrated-twin  — a migrated Anima holding the real balance exists
//                             (legacyMasterAccountId matches), but the persona's
//                             activeAnimaId is a DIFFERENT, balance-less Anima —
//                             the IdentityResolver (src/index.ts:385-397) minted
//                             a fresh Anima the first time this Telegram id
//                             messaged the bot, `MongoPersona.findOrCreate`
//                             (src/crystal/MongoPersona.ts:14-25) then no-ops on
//                             an existing persona instead of linking the
//                             migration's Anima into it, so the migrated Signum
//                             sits on a soul this persona never points to.
//   quarantined             — migration_accounts_done.disposition starts with
//                             'quarantine:' or 'row-collision:' for this legacy
//                             account — never auto-migrated; balance is real but
//                             was never minted into crystal pending review.
//   not-migrated            — no migration_accounts_done record for this legacy
//                             account at all (migration never reached it).
//   active-anima-mismatch   — activeAnimaId's own Anima carries a DIFFERENT
//                             legacyMasterAccountId than this Telegram user's —
//                             a persona-linking anomaly distinct from the
//                             resolver-fresh case above.
//   balance-drift           — none of the above explains it; the migrated
//                             Anima IS the active one and still disagrees with
//                             the legacy sum (a transform or commit bug).
//
// READ-ONLY. Connects to legacy + crystal, queries, prints, exits. Nothing is
// written, nothing is minted, nothing is linked.
//
// Usage:
//     ./scripts/run-with-env.sh npx tsx scripts/audit-telegram-legacy-balances.ts
//     ... --json     # machine-readable, one row per Telegram persona
//
// Env — legacy (source): LEGACY_MONGODB_URI ?? MONGO_PASS ?? MONGODB_URI,
//                         LEGACY_DB_NAME ?? MONGO_DB_NAME,
//                         LEGACY_USERCORE_COLLECTION (default 'userCore'),
//                         LEGACY_USERECONOMY_COLLECTION (default 'userEconomy'),
//                         LEGACY_CREDITLEDGER_COLLECTION (default 'credit_ledger')
// Env — crystal (target, read-only here): MONGODB_URI, DB_NAME
// =============================================================================

import { MongoClient, type Collection, type Document } from 'mongodb'
import {
  legacyToCrystalAccount,
  type LegacyUserCore,
  type LegacyUserEconomy,
  type LegacyLedgerRow,
} from '../src/migrations/accounts/legacyToCrystalAccount.js'

type Cause =
  | 'balance-matches'
  | 'orphaned-migrated-twin'
  | 'active-anima-mismatch'
  | 'quarantined'
  | 'not-migrated'
  | 'balance-drift'

interface Row {
  telegramId: string
  legacyMasterAccountId: string | null
  legacyConfirmedSum: number
  activeAnimaId: string
  activeAnimaBalance: string
  activeAnimaLegacyLink: string | null
  migratedTwinAnimaId: string | null
  migratedTwinBalance: string | null
  migrationDisposition: string | null
  cause: Cause
  mismatch: boolean
}

function redact(uri: string | undefined): string {
  return uri ? uri.replace(/\/\/.*@/, '//<redacted>@') : '(none)'
}

async function main(): Promise<void> {
  const json = process.argv.includes('--json')

  const SOURCE_URI = process.env.LEGACY_MONGODB_URI ?? process.env.MONGO_PASS ?? process.env.MONGODB_URI
  const SOURCE_DB = process.env.LEGACY_DB_NAME ?? process.env.MONGO_DB_NAME
  if (!SOURCE_URI) { console.error('source URI required — set LEGACY_MONGODB_URI, MONGO_PASS, or MONGODB_URI'); process.exit(1) }
  if (!SOURCE_DB) { console.error('source DB name required — set LEGACY_DB_NAME or MONGO_DB_NAME'); process.exit(1) }
  const USERCORE_COLL = process.env.LEGACY_USERCORE_COLLECTION ?? 'userCore'
  const USERECONOMY_COLL = process.env.LEGACY_USERECONOMY_COLLECTION ?? 'userEconomy'
  const CREDITLEDGER_COLL = process.env.LEGACY_CREDITLEDGER_COLLECTION ?? 'credit_ledger'

  const TARGET_URI = process.env.MONGODB_URI
  const TARGET_DB = process.env.DB_NAME
  if (!TARGET_URI) { console.error('crystal URI required — set MONGODB_URI'); process.exit(1) }
  if (!TARGET_DB) { console.error('crystal DB name required — set DB_NAME'); process.exit(1) }

  if (!json) {
    console.error(`[audit-telegram-legacy-balances] legacy: ${redact(SOURCE_URI)} db=${SOURCE_DB}`)
    console.error(`[audit-telegram-legacy-balances] crystal: ${redact(TARGET_URI)} db=${TARGET_DB}`)
  }

  const sourceClient = new MongoClient(SOURCE_URI)
  const targetClient = SOURCE_URI === TARGET_URI ? sourceClient : new MongoClient(TARGET_URI)
  await sourceClient.connect()
  if (targetClient !== sourceClient) await targetClient.connect()

  try {
    const srcDb = sourceClient.db(SOURCE_DB)
    const userCoreColl: Collection<Document> = srcDb.collection(USERCORE_COLL)
    const economyColl: Collection<Document> = srcDb.collection(USERECONOMY_COLL)
    const ledgerColl: Collection<Document> = srcDb.collection(CREDITLEDGER_COLL)

    const tgtDb = targetClient.db(TARGET_DB)
    const personaeColl: Collection<Document> = tgtDb.collection('personae')
    const animaeColl: Collection<Document> = tgtDb.collection('animae')
    const signaColl: Collection<Document> = tgtDb.collection('signa')
    const doneColl: Collection<Document> = tgtDb.collection('migration_accounts_done')

    // ─ Every legacy userCore with a Telegram identity, keyed by telegramId ───
    const legacyByTelegramId = new Map<string, LegacyUserCore>()
    for await (const doc of userCoreColl.find({ 'platformIdentities.telegram': { $exists: true, $ne: null } })) {
      const tgId = String((doc as { platformIdentities?: Record<string, unknown> }).platformIdentities?.telegram)
      if (tgId) legacyByTelegramId.set(tgId, doc as unknown as LegacyUserCore)
    }

    // ─ Every crystal Telegram persona ─────────────────────────────────────
    const personae = await personaeColl.find({ genus: 'telegram' }).toArray()

    const rows: Row[] = []
    for (const persona of personae) {
      const telegramId = String((persona as { externusId?: unknown }).externusId)
      const activeAnimaId = String((persona as { activeAnimaId?: unknown }).activeAnimaId ?? '')

      // ─ Legacy side: pure-transform sum for the matching userCore (if any) ──
      const userCore = legacyByTelegramId.get(telegramId)
      let legacyMasterAccountId: string | null = null
      let legacyConfirmedSum = 0
      if (userCore) {
        const mid = userCore._id
        const midStr = String(mid)
        legacyMasterAccountId = midStr
        const walletAddrs = (userCore.wallets ?? [])
          .map(w => (typeof w?.address === 'string' ? w.address.toLowerCase() : ''))
          .filter(Boolean)
        const or: Document[] = [{ master_account_id: { $in: [mid, midStr] } }]
        if (walletAddrs.length) or.push({ depositor_address: { $in: walletAddrs } })
        const ledgerRows = (await ledgerColl.find({ $or: or, status: 'CONFIRMED' }).toArray()) as unknown as LegacyLedgerRow[]
        const economyRow = (await economyColl.findOne({ masterAccountId: mid })) as unknown as LegacyUserEconomy | null
        const result = legacyToCrystalAccount(userCore, economyRow, ledgerRows)
        legacyConfirmedSum = result.log.legacyPointsSum
      }

      // ─ Crystal side: the balance the bot actually spends from ──────────
      const activeAnima = activeAnimaId ? await animaeColl.findOne({ id: activeAnimaId }) : null
      const activeAnimaLegacyLink = (activeAnima as { legacyMasterAccountId?: string } | null)?.legacyMasterAccountId ?? null
      const activeBalanceDocs = activeAnimaId
        ? await signaColl.find({ animaId: activeAnimaId, status: 'valid' }).toArray()
        : []
      const activeAnimaBalance = activeBalanceDocs.reduce((s, d) => s + BigInt(String(d.valor)), 0n)

      // ─ Does a migrated twin Anima exist for this legacy account? ────────
      let migratedTwinAnimaId: string | null = null
      let migratedTwinBalance: bigint | null = null
      let migrationDisposition: string | null = null
      if (legacyMasterAccountId) {
        const doneDoc = await doneColl.findOne({ _id: legacyMasterAccountId as unknown as Document['_id'] })
        migrationDisposition = (doneDoc as { disposition?: string } | null)?.disposition ?? null

        const twinAnima = await animaeColl.findOne({ legacyMasterAccountId })
        if (twinAnima) {
          migratedTwinAnimaId = String((twinAnima as { id?: string }).id)
          const twinDocs = await signaColl.find({ animaId: migratedTwinAnimaId, status: 'valid' }).toArray()
          migratedTwinBalance = twinDocs.reduce((s, d) => s + BigInt(String(d.valor)), 0n)
        }
      }

      const mismatch = BigInt(legacyConfirmedSum) !== activeAnimaBalance
      let cause: Cause = 'balance-matches'
      if (mismatch) {
        if (!legacyMasterAccountId) {
          // No legacy userCore carries this Telegram id at all — a crystal-only persona
          // (post-cutover signup, or a Telegram id the legacy db never saw). Nothing to
          // reconcile against; not a migration defect.
          cause = 'balance-matches'
        } else if (migratedTwinAnimaId && migratedTwinAnimaId !== activeAnimaId) {
          cause = activeAnimaLegacyLink && activeAnimaLegacyLink !== legacyMasterAccountId
            ? 'active-anima-mismatch'
            : 'orphaned-migrated-twin'
        } else if (migrationDisposition && (migrationDisposition.startsWith('quarantine:') || migrationDisposition.startsWith('row-collision:'))) {
          cause = 'quarantined'
        } else if (!migrationDisposition) {
          cause = 'not-migrated'
        } else {
          cause = 'balance-drift'
        }
      }

      rows.push({
        telegramId,
        legacyMasterAccountId,
        legacyConfirmedSum,
        activeAnimaId,
        activeAnimaBalance: activeAnimaBalance.toString(),
        activeAnimaLegacyLink,
        migratedTwinAnimaId,
        migratedTwinBalance: migratedTwinBalance !== null ? migratedTwinBalance.toString() : null,
        migrationDisposition,
        cause,
        mismatch: mismatch && legacyMasterAccountId !== null,
      })
    }

    const mismatches = rows.filter(r => r.mismatch)

    if (json) {
      console.log(JSON.stringify({ total: rows.length, mismatches: mismatches.length, rows }, null, 2))
    } else {
      console.log(`[audit-telegram-legacy-balances] ${rows.length} Telegram personae, ${mismatches.length} mismatched against the legacy ledger\n`)
      const byCause = new Map<Cause, number>()
      for (const r of mismatches) byCause.set(r.cause, (byCause.get(r.cause) ?? 0) + 1)
      console.log('── by cause ─────────────')
      for (const [cause, n] of byCause) console.log(`  ${cause}: ${n}`)
      console.log('')
      console.log('── mismatches ─────────────')
      for (const r of mismatches) {
        console.log(`  tg:${r.telegramId}  legacy=${r.legacyConfirmedSum}  active=${r.activeAnimaBalance} (anima ${r.activeAnimaId})  cause=${r.cause}`)
        if (r.migratedTwinAnimaId) console.log(`    migrated twin anima=${r.migratedTwinAnimaId} balance=${r.migratedTwinBalance} disposition=${r.migrationDisposition}`)
        else console.log(`    no migrated twin found  disposition=${r.migrationDisposition ?? '(no migration_accounts_done record)'}`)
      }
    }
  } finally {
    await sourceClient.close()
    if (targetClient !== sourceClient) await targetClient.close()
  }
}

main().catch(err => { console.error(err); process.exit(1) })

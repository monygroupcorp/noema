/**
 * provision-synthetic-agent.ts
 *
 * Provisions a synthetic Legatus directly via `AgentProvisioner.provision()` —
 * bypassing `agentCompatRouter`'s JWT/JWKS verification — for a test fixture that
 * has no real on-chain party behind it (no NFT, no JWKS issuer to verify against).
 * Reuses the existing camelcabal-1 treasury's starter-workspace template, exactly
 * as a verified onboarding would, but skips the identity-proof step this one has
 * nothing to prove.
 *
 * Idempotent: re-running with the same --agent-id resumes/no-ops, same as the
 * JWT path (`AgentProvisioner.provision()`'s own idempotency on `agentId`).
 *
 * Usage:
 *   DB_NAME=noemaplane MONGODB_URI=... npx tsx scripts/admin/provision-synthetic-agent.ts \
 *     --agent-id noema-walk-test --confirm noema-walk-test [--points 1000]
 *
 * DB_NAME has no default on purpose — the crystal app's own default ('noema') is the
 * stale legacy DB, not production (see .env-example §2 SILENT-WRONG). Pass it explicitly.
 */

import { MongoClient } from 'mongodb'
import { MongoLegatus } from '../../src/crystal/MongoLegatus.js'
import { MongoSignorum } from '../../src/crystal/MongoSignorum.js'
import { MongoModorum } from '../../src/crystal/MongoModorum.js'
import { MongoAnima } from '../../src/crystal/MongoAnima.js'
import { AgentProvisioner } from '../../src/crystal/AgentProvisioner.js'
import { CAMEL_TREASURY } from '../../src/crystal/seeds/camel.js'

const ZERO_ADDRESS = `0x${'0'.repeat(40)}`
const SYNTHETIC_ISSUER_ID = 'internal:noema-walk-test-seed'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? undefined : process.argv[i + 1]
}

async function main() {
  const agentId = arg('agent-id') ?? 'noema-walk-test'
  const confirm = arg('confirm')
  const points = BigInt(arg('points') ?? '1000') // ~$0.337 — small on purpose

  if (confirm !== agentId) {
    console.error(`Refusing to run: pass --confirm ${agentId} to acknowledge this writes to DB_NAME='${process.env.DB_NAME}'.`)
    process.exit(1)
  }

  const uri = process.env.MONGODB_URI
  const dbName = process.env.DB_NAME
  if (!uri) throw new Error('MONGODB_URI is required')
  if (!dbName) throw new Error('DB_NAME is required (no default — see script header)')

  console.log(`[provision-synthetic-agent] agentId='${agentId}' DB_NAME='${dbName}' starterPoints=${points}`)

  const client = new MongoClient(uri, { socketTimeoutMS: 45_000 })
  await client.connect()
  try {
    const db = client.db(dbName)
    const legati = new MongoLegatus(db.collection('legati'))
    const signorum = new MongoSignorum(db.collection('signa'), client)
    const modorum = new MongoModorum(db.collection('modi'))
    const animae = new MongoAnima(db.collection('animae'))

    const existing = await legati.findByAgentId(agentId)
    let animaId = existing?.animaId
    if (!animaId) {
      const anima = await animae.create({ nomen: `Noema Walk Test (synthetic, not camel404)` })
      animaId = anima.id
      console.log(`[provision-synthetic-agent] created anima ${animaId}`)
    }

    const provisioner = new AgentProvisioner({
      legati,
      signorum,
      modorum,
      treasury: (treasuryId) => (treasuryId === CAMEL_TREASURY.treasuryId ? CAMEL_TREASURY : null),
    })

    const outcome = await provisioner.provision(CAMEL_TREASURY.treasuryId, {
      agentAnimaId: animaId,
      agentId,
      ownerAddress: ZERO_ADDRESS, // the null address — deliberately no real on-chain holder
      issuerId: SYNTHETIC_ISSUER_ID,
      scope: ['generate'],
      nftName: 'Noema Walk Test',
      nftDescription: 'Synthetic test fixture for /widget — not camel404, not a real on-chain holder.',
    })

    if (!outcome.ok) {
      console.error(`[provision-synthetic-agent] provision() failed: ${outcome.code} — ${outcome.message}`)
      process.exit(1)
    }

    console.log(`[provision-synthetic-agent] legatus ready: id=${outcome.legatus.id} status=${outcome.legatus.status} animaId=${outcome.legatus.animaId}`)

    const balance = await signorum.balance({ animaId: outcome.legatus.animaId })
    if (balance <= 0n && points > 0n) {
      // camelcabal-1's starterGrant is 0 (faucet off; this mirrors the admin `grant` route,
      // not a transfer from the real treasury, since no real agent's grant should fund a fixture).
      await signorum.issue({
        animaId: outcome.legatus.animaId,
        forma: 'minted',
        valor: points,
        auctor: 'admin:synthetic-agent-seed',
        contextId: agentId,
      })
      console.log(`[provision-synthetic-agent] issued ${points} starter points`)
    } else {
      console.log(`[provision-synthetic-agent] balance already ${balance} — skipped funding`)
    }

    const finalBalance = await signorum.balance({ animaId: outcome.legatus.animaId })
    console.log(`[provision-synthetic-agent] done. balance=${finalBalance}. Widget: https://noema.art/widget/${agentId}`)
  } finally {
    await client.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

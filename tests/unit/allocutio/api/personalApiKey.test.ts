// =============================================================================
// Personal API keys — any signed-in account mints a key for itself, on its own credits.
// =============================================================================
//
// Three layers, each against the real code and in-memory fakes (no Mongo):
//
//   • crystal  — mint / list / revoke, with no partner record, contract or billing account;
//   • acceptor — a personal key resolves to its holder WITHOUT the key prefix, which is what
//                keeps it off the B2B meter; a partner key keeps the prefix;
//   • router   — GET/POST/DELETE /v1/me/api-keys, managed from a session only.
// =============================================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import express from 'express'

import { createApiRouter, type ApiFacade, type Identity } from '../../../../src/allocutio/api/apiRouter.js'
import { Errors } from '../../../../src/allocutio/api/errors.js'
import type { AuctorKey } from '../../../../src/flow/types.js'
import type { Credentials } from '../../../../src/allocutio/api/IdentityResolver.js'
import { IdentityResolver } from '../../../../src/allocutio/api/IdentityResolver.js'
import { makeCredentialAcceptors, type AcceptorDeps } from '../../../../src/allocutio/api/apiAcceptors.js'
import {
  mintPersonalApiKey,
  listPersonalApiKeys,
  revokePersonalApiKey,
  verifyApiKeyToAccountId,
  appendApiKeyRecord,
  PERSONAL_KEY_NAME,
  PARTNER_KEY_NAME,
  MAX_ACTIVE_PERSONAL_KEYS,
  PersonalKeyRefused,
  type ApiKeyEntry,
  type ApiKeyUsersCollection,
} from '../../../../src/crystal/apiKeys.js'
import type { Persona, PersonaGenus } from '../../../../src/types/persona.js'

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class FakeUsersCollection implements ApiKeyUsersCollection {
  docs = new Map<string, { _id: string; apiKeys: ApiKeyEntry[] }>()
  async findOne(filter: Record<string, unknown>): Promise<{ _id: unknown; apiKeys?: ApiKeyEntry[] } | null> {
    if (filter._id !== undefined) return this.docs.get(String(filter._id)) ?? null
    const prefix = filter['apiKeys.keyPrefix']
    if (typeof prefix === 'string') {
      for (const doc of this.docs.values()) if (doc.apiKeys.some(k => k.keyPrefix === prefix)) return doc
    }
    return null
  }
  async updateOne(
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: { upsert?: boolean; arrayFilters?: Record<string, unknown>[] },
  ): Promise<unknown> {
    const id = String(filter._id)
    let doc = this.docs.get(id)
    if (!doc) {
      if (!options?.upsert) return { matchedCount: 0 }
      doc = { _id: id, apiKeys: [] }
      this.docs.set(id, doc)
    }
    const push = (update as { $push?: { apiKeys: ApiKeyEntry } }).$push
    if (push?.apiKeys) doc.apiKeys.push(push.apiKeys)
    const set = (update as { $set?: Record<string, unknown> })['$set']
    if (set && 'apiKeys.$[elem].status' in set) {
      const spec = (options?.arrayFilters?.[0] ?? {}) as Record<string, unknown>
      for (const k of doc.apiKeys) {
        const fields = k as unknown as Record<string, unknown>
        if (Object.entries(spec).some(([path, want]) => fields[path.replace(/^elem\./, '')] !== want)) continue
        k.status = set['apiKeys.$[elem].status'] as ApiKeyEntry['status']
      }
    }
    return { matchedCount: 1 }
  }
}

function fakePersonae() {
  const byKey = new Map<string, Persona>()
  return {
    async findByExternus(genus: PersonaGenus, externusId: string): Promise<Persona | null> {
      return byKey.get(`${genus}\0${externusId}`) ?? null
    },
    async findOrCreate(genus: PersonaGenus, externusId: string, defaults?: { animaId: string }): Promise<Persona> {
      const existing = byKey.get(`${genus}\0${externusId}`)
      if (existing) return existing
      const p: Persona = {
        id: `persona-${byKey.size + 1}`, activeAnimaId: defaults!.animaId, animaIds: [defaults!.animaId],
        genus, externusId, status: 'active', natum: new Date(), visum: new Date(),
      }
      byKey.set(`${genus}\0${externusId}`, p)
      return p
    },
  }
}

/** The real acceptor chain over `usersCol`, with an `animae` that refuses to mint — a key must
 *  always land on the anima that minted it, never on a fresh one. */
function realResolver(personae: ReturnType<typeof fakePersonae>, usersCol: FakeUsersCollection): IdentityResolver {
  const animae: AcceptorDeps['animae'] = { async create() { throw new Error('must not mint a new anima') } }
  return new IdentityResolver(makeCredentialAcceptors({
    personae,
    animae,
    verifyApiKeyToAccountId: (k: string) => verifyApiKeyToAccountId(usersCol, k),
    // A partner gate that would refuse everything: proves a personal key never reaches it.
    partnerKeyAdmitted: async () => false,
  }))
}

// ---------------------------------------------------------------------------
// Crystal
// ---------------------------------------------------------------------------

test('mintPersonalApiKey: a plain account with no partner record gets a working key, tagged personal', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const now = new Date('2026-12-02T10:00:00.000Z')
  const { apiKey, key } = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice', { label: '  laptop agent ', now })
  assert.match(apiKey, /^ms2_[0-9a-f]{48}$/)
  assert.deepEqual(key, { keyPrefix: apiKey.slice(0, 12), status: 'active', natum: now.toISOString(), label: 'laptop agent' })
  const stored = usersCol.docs.get('anima-alice')!.apiKeys[0]!
  assert.equal(stored.name, PERSONAL_KEY_NAME)
  assert.equal(stored.contractVersion, undefined, 'a personal key is bound to no B2B agreement')
  assert.ok(!JSON.stringify(stored).includes(apiKey), 'the raw key is never stored')
})

test('listPersonalApiKeys: newest first, never a secret, never a partner key', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  await appendApiKeyRecord(usersCol, 'anima-alice', { keyPrefix: 'ms2_partner0', keyHash: 'h', status: 'active', name: PARTNER_KEY_NAME })
  const a = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice', { label: 'one' })
  const b = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice', { label: 'two' })
  const keys = await listPersonalApiKeys(usersCol, 'anima-alice')
  assert.deepEqual(keys.map(k => k.label), ['two', 'one'])
  assert.deepEqual(keys.map(k => k.keyPrefix), [b.key.keyPrefix, a.key.keyPrefix])
  for (const k of keys) assert.equal('keyHash' in k, false)
})

test('mintPersonalApiKey: refuses past the live-key cap, and a revoke frees a slot', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const minted = []
  for (let i = 0; i < MAX_ACTIVE_PERSONAL_KEYS; i++) minted.push(await mintPersonalApiKey({ personae, usersCol }, 'anima-alice'))
  await assert.rejects(
    mintPersonalApiKey({ personae, usersCol }, 'anima-alice'),
    (e: unknown) => e instanceof PersonalKeyRefused && e.reason === 'too_many_keys',
  )
  assert.equal(await revokePersonalApiKey(usersCol, 'anima-alice', minted[0]!.key.keyPrefix), true)
  await mintPersonalApiKey({ personae, usersCol }, 'anima-alice')
})

test('mintPersonalApiKey: refuses an over-long label', async () => {
  await assert.rejects(
    mintPersonalApiKey({ personae: fakePersonae(), usersCol: new FakeUsersCollection() }, 'anima-alice', { label: 'x'.repeat(65) }),
    (e: unknown) => e instanceof PersonalKeyRefused && e.reason === 'label_too_long',
  )
})

test('revokePersonalApiKey: only the caller\'s own personal key — never a partner key, never another account\'s', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  await appendApiKeyRecord(usersCol, 'anima-alice', { keyPrefix: 'ms2_partner0', keyHash: 'h', status: 'active', name: PARTNER_KEY_NAME })
  const bob = await mintPersonalApiKey({ personae, usersCol }, 'anima-bob')
  assert.equal(await revokePersonalApiKey(usersCol, 'anima-alice', 'ms2_partner0'), false)
  assert.equal(await revokePersonalApiKey(usersCol, 'anima-alice', bob.key.keyPrefix), false)
  assert.equal(usersCol.docs.get('anima-alice')!.apiKeys[0]!.status, 'active')
  assert.equal(usersCol.docs.get('anima-bob')!.apiKeys[0]!.status, 'active')
})

// ---------------------------------------------------------------------------
// Acceptor
// ---------------------------------------------------------------------------

test('a personal key resolves to its holder with no key prefix — the B2B meter never sees it', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const { apiKey } = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice')
  const caller = await realResolver(personae, usersCol).resolveCaller({ apiKey })
  assert.deepEqual(caller, { auctor: { animaId: 'anima-alice' } })
})

test('a partner key still carries its prefix to the meter — only personal keys drop it', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  await personae.findOrCreate('api', 'anima-p', { animaId: 'anima-p' })
  const raw = 'ms2_' + 'ab'.repeat(24)
  const { createHash } = await import('node:crypto')
  await appendApiKeyRecord(usersCol, 'anima-p', {
    keyPrefix: raw.slice(0, 12), keyHash: createHash('sha256').update(raw).digest('hex'), status: 'active', name: PARTNER_KEY_NAME,
  })
  const animae: AcceptorDeps['animae'] = { async create() { throw new Error('must not mint a new anima') } }
  const resolver = new IdentityResolver(makeCredentialAcceptors({
    personae, animae, verifyApiKeyToAccountId: (k: string) => verifyApiKeyToAccountId(usersCol, k),
  }))
  assert.deepEqual(await resolver.resolveCaller({ apiKey: raw }), { auctor: { animaId: 'anima-p' }, keyPrefix: raw.slice(0, 12) })
  // And the partner gate still applies to it: the resolver whose gate refuses everything refuses it.
  await assert.rejects(realResolver(personae, usersCol).resolveCaller({ apiKey: raw }))
})

test('a revoked personal key stops authenticating on its next request', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const { apiKey, key } = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice')
  const resolver = realResolver(personae, usersCol)
  assert.deepEqual(await resolver.resolve({ apiKey }), { animaId: 'anima-alice' })
  await revokePersonalApiKey(usersCol, 'anima-alice', key.keyPrefix)
  await assert.rejects(resolver.resolve({ apiKey }))
})

test('an erased account\'s personal key stops authenticating, and mints no fresh anima', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const { apiKey } = await mintPersonalApiKey({ personae, usersCol }, 'anima-alice')
  const erased = new Set(['anima-alice'])
  const animae: AcceptorDeps['animae'] = { async create() { throw new Error('must not mint a new anima') } }
  const resolver = new IdentityResolver(makeCredentialAcceptors({
    personae,
    animae,
    verifyApiKeyToAccountId: (k: string) => verifyApiKeyToAccountId(usersCol, k),
    denylist: { async has(id: string) { return erased.has(id) } } as never,
  }))
  await assert.rejects(resolver.resolve({ apiKey }))
})

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const emptyApi = {} as unknown as ApiFacade

// Session callers are `Bearer <animaId>`; any `x-api-key` resolves to anima-alice, as a real
// valid key would — so the refusal below is about the credential KIND, not its validity.
const fakeIdentity: Identity = {
  async resolve(creds: Credentials): Promise<AuctorKey> {
    if (creds.commitment) return { commitment: creds.commitment }
    if (creds.apiKey) return { animaId: 'anima-alice' }
    if (creds.authorization?.startsWith('Bearer ')) return { animaId: creds.authorization.slice(7) }
    throw Errors.authMissing()
  },
  async resolveCaller(creds: Credentials) {
    return { auctor: await this.resolve(creds) }
  },
}

function serve(router: express.Router): Promise<{ base: string; close: () => void }> {
  const app = express()
  app.use(express.json())
  app.use('/v1', router)
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({ base: `http://127.0.0.1:${port}`, close: () => server.close() })
    })
  })
}

function call(base: string, method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = http.request(`${base}/v1${path}`, {
      method,
      headers: { ...headers, ...(payload ? { 'content-type': 'application/json' } : {}) },
    }, (res) => {
      let data = ''
      res.on('data', (c) => (data += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data ? JSON.parse(data) : undefined }))
    })
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

/** A router wired with the key store and NO partner directory at all — a personal key must not
 *  need one. `partners`/`contracts` are present only because the deps type carries them. */
function keyRouter(personae: ReturnType<typeof fakePersonae>, usersCol: FakeUsersCollection) {
  const nobody = { async find() { return null } } as never
  const unsigned = { async findCurrent() { return null } } as never
  return createApiRouter({ api: emptyApi, identity: fakeIdentity, apiKeys: { personae, usersCol, partners: nobody, contracts: unsigned } })
}

test('POST/GET/DELETE /v1/me/api-keys: a non-partner mints, sees the key once, lists it, revokes it', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  const s = await serve(keyRouter(personae, usersCol))
  const session = { authorization: 'Bearer anima-alice' }
  try {
    const minted = await call(s.base, 'POST', '/me/api-keys', session, { label: 'my agent' })
    assert.equal(minted.status, 200)
    assert.match(minted.body.apiKey, /^ms2_[0-9a-f]{48}$/)
    assert.equal(minted.body.key.label, 'my agent')

    // The raw key authenticates as the caller through the real chain.
    assert.deepEqual(await realResolver(personae, usersCol).resolve({ apiKey: minted.body.apiKey }), { animaId: 'anima-alice' })

    const listed = await call(s.base, 'GET', '/me/api-keys', session)
    assert.equal(listed.status, 200)
    assert.equal(listed.body.max, MAX_ACTIVE_PERSONAL_KEYS)
    assert.deepEqual(listed.body.keys.map((k: { keyPrefix: string; status: string }) => [k.keyPrefix, k.status]), [[minted.body.key.keyPrefix, 'active']])
    assert.ok(!JSON.stringify(listed.body).includes(minted.body.apiKey), 'the list never carries the secret')

    const revoked = await call(s.base, 'DELETE', `/me/api-keys/${minted.body.key.keyPrefix}`, session)
    assert.equal(revoked.status, 200)
    const again = await call(s.base, 'DELETE', `/me/api-keys/${minted.body.key.keyPrefix}`, session)
    assert.equal(again.status, 404)
    await assert.rejects(realResolver(personae, usersCol).resolve({ apiKey: minted.body.apiKey }))
  } finally { s.close() }
})

test('/v1/me/api-keys: refused for an API-key caller and for an anonymous caller', async () => {
  const s = await serve(keyRouter(fakePersonae(), new FakeUsersCollection()))
  try {
    for (const [method, path] of [['GET', '/me/api-keys'], ['POST', '/me/api-keys'], ['DELETE', '/me/api-keys/ms2_aaaaaaaa']] as const) {
      const byKey = await call(s.base, method, path, { 'x-api-key': 'ms2_valid' })
      assert.equal(byKey.status, 403, `${method} ${path} with an API key`)
      const anon = await call(s.base, method, path, { 'x-commitment': 'c-1' })
      assert.equal(anon.status, 403, `${method} ${path} anonymously`)
    }
  } finally { s.close() }
})

test('POST /v1/me/api-keys: 409 past the cap, 400 on a bad label', async () => {
  const personae = fakePersonae()
  const usersCol = new FakeUsersCollection()
  for (let i = 0; i < MAX_ACTIVE_PERSONAL_KEYS; i++) await mintPersonalApiKey({ personae, usersCol }, 'anima-alice')
  const s = await serve(keyRouter(personae, usersCol))
  const session = { authorization: 'Bearer anima-alice' }
  try {
    assert.equal((await call(s.base, 'POST', '/me/api-keys', session, {})).status, 409)
    assert.equal((await call(s.base, 'POST', '/me/api-keys', { authorization: 'Bearer anima-bob' }, { label: 7 })).status, 400)
  } finally { s.close() }
})

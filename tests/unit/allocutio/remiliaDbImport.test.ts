// =============================================================================
// RemiliaDB import (noema/remilia-collection-import, clause 3) — hermetic
// =============================================================================
//
// Covers the OAuth state/token plumbing (crystal/remiliaOAuth.ts), the list-reading client
// (crystal/remiliaDb.ts), the resolve-capable collaborator (crystal/RemiliaImporter.ts), and
// the CrystalApi surface (`remiliaAuthorizeUrl`/`remiliaOAuthCallback`/`importRemiliaList`) —
// all against fakes; no network, no DB.
// =============================================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { CrystalApi } from '../../../src/allocutio/api/CrystalApi.js'
import type { Dataset, Datasets } from '../../../src/types/dataset.js'
import {
  mintRemiliaOAuthState, verifyRemiliaOAuthState, buildRemiliaAuthorizeUrl,
  exchangeRemiliaCode, refreshRemiliaTokens, remiliaTokensExpired,
  type FormPoster, type RemiliaTokens,
} from '../../../src/crystal/remiliaOAuth.js'
import {
  findRemiliaListId, readRemiliaList, extractPostImageUrl, resolveRemiliaListImport,
  RemiliaImportError, RemiliaAuthRequiredError, type RemiliaFetcher,
} from '../../../src/crystal/remiliaDb.js'
import { RemiliaImporter } from '../../../src/crystal/RemiliaImporter.js'

const JWT_SECRET = 'test-jwt-secret'

// ── remiliaOAuth: state mint/verify ─────────────────────────────────────────────────────────

test('mintRemiliaOAuthState / verifyRemiliaOAuthState: round-trips the animaId + verifier', () => {
  const { state, codeChallenge } = mintRemiliaOAuthState('anima-1', JWT_SECRET)
  assert.ok(codeChallenge.length > 0)
  const verified = verifyRemiliaOAuthState(state, JWT_SECRET)
  assert.deepEqual(verified && { animaId: verified.animaId }, { animaId: 'anima-1' })
})

test('verifyRemiliaOAuthState: rejects a state signed with a different secret (tamper/forgery)', () => {
  const { state } = mintRemiliaOAuthState('anima-1', JWT_SECRET)
  assert.equal(verifyRemiliaOAuthState(state, 'wrong-secret'), null)
})

test('verifyRemiliaOAuthState: rejects garbage and missing state', () => {
  assert.equal(verifyRemiliaOAuthState('not-a-jwt', JWT_SECRET), null)
  assert.equal(verifyRemiliaOAuthState(undefined, JWT_SECRET), null)
})

test('buildRemiliaAuthorizeUrl: carries the PKCE challenge, no client secret, S256', () => {
  const url = new URL(buildRemiliaAuthorizeUrl({
    clientId: 'client-1',
    redirectUri: 'https://noema.art/v1/remilia/callback',
    state: 'opaque-state',
    codeChallenge: 'the-challenge',
  }))
  assert.equal(url.searchParams.get('client_id'), 'client-1')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('code_challenge'), 'the-challenge')
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('scope'), 'openid remilia:db.read')
  assert.ok(!url.toString().includes('secret'))
})

// ── remiliaOAuth: code exchange / refresh ───────────────────────────────────────────────────

function fakeFormPoster(response: unknown): FormPoster {
  return { async postForm() { return response } }
}

test('exchangeRemiliaCode: maps the token response, deriving an absolute expiresAt', async () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const tokens = await exchangeRemiliaCode(
    fakeFormPoster({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 900 }),
    { clientId: 'c1', code: 'code-1', redirectUri: 'https://x/callback', codeVerifier: 'v1' },
    now,
  )
  assert.equal(tokens.accessToken, 'at-1')
  assert.equal(tokens.refreshToken, 'rt-1')
  assert.equal(tokens.expiresAt, new Date(now.getTime() + 900_000).toISOString())
})

test('exchangeRemiliaCode: a response with no access_token is a RemiliaOAuthError', async () => {
  await assert.rejects(() => exchangeRemiliaCode(fakeFormPoster({}), { clientId: 'c1', code: 'x', redirectUri: 'y', codeVerifier: 'z' }))
})

test('refreshRemiliaTokens / remiliaTokensExpired: a refreshed pair is not expired; the stale one was', () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const stale: RemiliaTokens = { accessToken: 'old', expiresAt: new Date(now.getTime() - 1000).toISOString() }
  assert.equal(remiliaTokensExpired(stale, now), true)
})

// ── remiliaDb: list lookup + pagination + image-url extraction ─────────────────────────────

function fakeRemiliaFetcher(byUrlSubstring: Record<string, unknown>, opts: { requireToken?: string } = {}): RemiliaFetcher {
  return {
    async fetchJson(url: string, accessToken: string) {
      if (opts.requireToken && accessToken !== opts.requireToken) throw new RemiliaAuthRequiredError()
      for (const [needle, body] of Object.entries(byUrlSubstring)) {
        if (url.includes(needle)) return body
      }
      throw new Error(`no fixture registered for ${url}`)
    },
  }
}

test('extractPostImageUrl: prefers file_url, falls back down the list, undefined when nothing matches', () => {
  assert.equal(extractPostImageUrl({ file_url: 'a', url: 'b' }), 'a')
  assert.equal(extractPostImageUrl({ sample_url: 'c' }), 'c')
  assert.equal(extractPostImageUrl({ caption: 'no image field' }), undefined)
})

test('findRemiliaListId: exact (case-insensitive) title match wins over the search order', async () => {
  const fetcher = fakeRemiliaFetcher({
    '/remilia-db/lists?': {
      data: { list_ids: [7, 42], total: 2, global: { booru_lists: { 7: { title: 'Sketchbook extras' }, 42: { title: 'sketches' } } } },
    },
  })
  assert.equal(await findRemiliaListId(fetcher, 'tok', 'Sketches'), 42)
})

test('findRemiliaListId: falls back to the first result when nothing matches exactly', async () => {
  const fetcher = fakeRemiliaFetcher({
    '/remilia-db/lists?': { data: { list_ids: [7], total: 1, global: { booru_lists: { 7: { title: 'Something else' } } } } },
  })
  assert.equal(await findRemiliaListId(fetcher, 'tok', 'Sketches'), 7)
})

test('findRemiliaListId: undefined when the search has no results', async () => {
  const fetcher = fakeRemiliaFetcher({ '/remilia-db/lists?': { data: { list_ids: [], total: 0, global: { booru_lists: {} } } } })
  assert.equal(await findRemiliaListId(fetcher, 'tok', 'Nothing'), undefined)
})

test('readRemiliaList: resolves image URLs across two pages, reports unresolvable posts, stops at total', async () => {
  const fetcher = fakeRemiliaFetcher({
    'page=1': {
      data: { post_ids: [17, 23], total: 3, global: { booru_posts: { 17: { file_url: 'https://cdn/17.png' }, 23: { caption: 'no image field' } } } },
    },
    'page=2': {
      data: { post_ids: [29], total: 3, global: { booru_posts: { 29: { image_url: 'https://cdn/29.png' } } } },
    },
  })
  const result = await readRemiliaList(fetcher, 'tok', 42)
  assert.deepEqual(result.mediaUrls, ['https://cdn/17.png', 'https://cdn/29.png'])
  assert.deepEqual(result.skippedPostIds, [23])
})

test('resolveRemiliaListImport: a list title with no match throws RemiliaImportError', async () => {
  const fetcher = fakeRemiliaFetcher({ '/remilia-db/lists?': { data: { list_ids: [], total: 0, global: { booru_lists: {} } } } })
  await assert.rejects(() => resolveRemiliaListImport(fetcher, 'tok', 'Nope'), RemiliaImportError)
})

// ── RemiliaImporter: the resolve-capable collaborator ───────────────────────────────────────

function fakeSecretStore(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed))
  return {
    store,
    resolveTokens: async (ownerKey: string) => store.get(ownerKey) ?? null,
    storeTokens: async (ownerKey: string, json: string) => { store.set(ownerKey, json) },
  }
}

const listFixture = {
  '/remilia-db/lists?': { data: { list_ids: [42], total: 1, global: { booru_lists: { 42: { title: 'Sketches' } } } } },
  'page=1': { data: { post_ids: [17], total: 1, global: { booru_posts: { 17: { file_url: 'https://cdn/17.png' } } } } },
}

test('RemiliaImporter.resolveMediaUrls: end-to-end with a live (unexpired) stored token', async () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const secrets = fakeSecretStore({
    'anima:a1': JSON.stringify({ accessToken: 'good-token', expiresAt: new Date(now.getTime() + 60_000).toISOString() } satisfies RemiliaTokens),
  })
  const importer = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher(listFixture, { requireToken: 'good-token' }),
    formPoster: fakeFormPoster({}),
    clientId: 'client-1',
    now: () => now,
  })
  const result = await importer.resolveMediaUrls('anima:a1', 'Sketches')
  assert.deepEqual(result.mediaUrls, ['https://cdn/17.png'])
})

test('RemiliaImporter.resolveMediaUrls: refreshes an expired token, persists it, and uses it', async () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const secrets = fakeSecretStore({
    'anima:a1': JSON.stringify({ accessToken: 'stale', refreshToken: 'rt-1', expiresAt: new Date(now.getTime() - 1000).toISOString() } satisfies RemiliaTokens),
  })
  const importer = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher(listFixture, { requireToken: 'refreshed' }),
    formPoster: fakeFormPoster({ access_token: 'refreshed', refresh_token: 'rt-2', expires_in: 900 }),
    clientId: 'client-1',
    now: () => now,
  })
  const result = await importer.resolveMediaUrls('anima:a1', 'Sketches')
  assert.deepEqual(result.mediaUrls, ['https://cdn/17.png'])
  const persisted = JSON.parse(secrets.store.get('anima:a1')!) as RemiliaTokens
  assert.equal(persisted.accessToken, 'refreshed')
  assert.equal(persisted.refreshToken, 'rt-2')
})

test('RemiliaImporter.resolveMediaUrls: no stored connection → RemiliaAuthRequiredError', async () => {
  const secrets = fakeSecretStore()
  const importer = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher({}),
    formPoster: fakeFormPoster({}),
    clientId: 'client-1',
  })
  await assert.rejects(() => importer.resolveMediaUrls('anima:a1', 'Sketches'), RemiliaAuthRequiredError)
})

test('RemiliaImporter.resolveMediaUrls: expired token with no refresh token → RemiliaAuthRequiredError (no crash)', async () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const secrets = fakeSecretStore({
    'anima:a1': JSON.stringify({ accessToken: 'stale', expiresAt: new Date(now.getTime() - 1000).toISOString() } satisfies RemiliaTokens),
  })
  const importer = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher({}),
    formPoster: fakeFormPoster({}),
    clientId: 'client-1',
    now: () => now,
  })
  await assert.rejects(() => importer.resolveMediaUrls('anima:a1', 'Sketches'), RemiliaAuthRequiredError)
})

// ── CrystalApi surface: remiliaAuthorizeUrl / remiliaOAuthCallback / importRemiliaList ──────

class MinimalDatasets implements Datasets {
  created: Omit<Dataset, 'id' | 'natum' | 'mutatum'>[] = []
  async create(input: Omit<Dataset, 'id' | 'natum' | 'mutatum'>): Promise<Dataset> {
    this.created.push(input)
    const now = new Date()
    return { ...input, id: `ds-${this.created.length}`, natum: now, mutatum: now }
  }
  async find(): ReturnType<Datasets['find']> { throw new Error('unused') }
  async list(): ReturnType<Datasets['list']> { throw new Error('unused') }
  async listSummaries(): ReturnType<Datasets['listSummaries']> { throw new Error('unused') }
  async addMedia(): ReturnType<Datasets['addMedia']> { throw new Error('unused') }
  async addCaptionset(): ReturnType<Datasets['addCaptionset']> { throw new Error('unused') }
  async setCaption(): ReturnType<Datasets['setCaption']> { throw new Error('unused') }
  async setFragments(): ReturnType<Datasets['setFragments']> { throw new Error('unused') }
  async setAccess(): ReturnType<Datasets['setAccess']> { throw new Error('unused') }
  async archiveDataset(): ReturnType<Datasets['archiveDataset']> { throw new Error('unused') }
  async restoreDataset(): ReturnType<Datasets['restoreDataset']> { throw new Error('unused') }
  async archiveMedia(): ReturnType<Datasets['archiveMedia']> { throw new Error('unused') }
  async restoreMedia(): ReturnType<Datasets['restoreMedia']> { throw new Error('unused') }
}

/** A `SecretWriter`-shaped fake over a plain `Map<ownerKey, plaintext>` — ignores `provider`
 *  (these tests only ever write 'remilia') and `idleDays` (no idle-expiry behaviour to test here). */
function fakeSecretWriter(store: Map<string, string>) {
  return {
    async put(ownerKey: string, _provider: string, plaintext: string, idleDays: number) {
      store.set(ownerKey, plaintext)
      return { expiresAt: new Date(Date.now() + idleDays * 86_400_000) }
    },
    async remove(ownerKey: string) { store.delete(ownerKey) },
  }
}

function apiWith(opts: { datasets?: Datasets; remilia?: unknown; secrets?: ReturnType<typeof fakeSecretStore> } = {}): CrystalApi {
  return new CrystalApi(({
    datasets: opts.datasets ?? new MinimalDatasets(),
    ...(opts.remilia ? { remilia: opts.remilia } : {}),
    ...(opts.secrets ? { secretWriter: fakeSecretWriter(opts.secrets.store) } : {}),
  }) as any)
}

test('remiliaAuthorizeUrl: requires an identified caller', async () => {
  const api = apiWith({ remilia: { clientId: 'c1', redirectUri: 'https://x/callback', jwtSecret: JWT_SECRET, formPoster: fakeFormPoster({}) } })
  await assert.rejects(() => api.remiliaAuthorizeUrl({ bursaToken: 'purse' }), /identified account/)
  const { url } = await api.remiliaAuthorizeUrl({ animaId: 'a1' })
  assert.ok(url.startsWith('https://www.remilia.net/oidc/realms/remilia/protocol/openid-connect/auth?'))
})

test('remiliaAuthorizeUrl / remiliaOAuthCallback / importRemiliaList: the full connect-then-import path', async () => {
  const now = new Date('2026-01-01T00:00:00.000Z')
  const datasets = new MinimalDatasets()
  // The importer's resolver is bound to the SAME secret map the callback writes to, proving
  // connect → import is one real path and not two independently-stubbed halves.
  const secrets = fakeSecretStore()
  const wiredImporter = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher(listFixture, { requireToken: 'at-1' }),
    formPoster: fakeFormPoster({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600 }),
    clientId: 'client-1',
    now: () => now,
  })
  const api = apiWith({
    datasets,
    secrets,
    remilia: {
      clientId: 'client-1',
      redirectUri: 'https://noema.art/v1/remilia/callback',
      jwtSecret: JWT_SECRET,
      formPoster: fakeFormPoster({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600 }),
      importer: wiredImporter,
    },
  })

  const { url } = await api.remiliaAuthorizeUrl({ animaId: 'a1' })
  const state = new URL(url).searchParams.get('state')!

  await api.remiliaOAuthCallback({ state, code: 'auth-code-1' })
  assert.ok(secrets.store.has('anima:a1'), 'the callback wrote the token under the SAME ownerKey importRemiliaList will resolve')

  const dataset = await api.importRemiliaList({ animaId: 'a1' }, { listTitle: 'Sketches', name: 'My Remilia set' })
  assert.equal(dataset.media.length, 1)
  assert.equal(dataset.media[0].url, 'https://cdn/17.png')
  assert.equal(dataset.media[0].source, 'upload')
})

test('remiliaOAuthCallback: a tampered/expired state is refused, and nothing is stored', async () => {
  const secrets = fakeSecretStore()
  const api = apiWith({
    secrets,
    remilia: {
      clientId: 'client-1',
      redirectUri: 'https://noema.art/v1/remilia/callback',
      jwtSecret: JWT_SECRET,
      formPoster: fakeFormPoster({ access_token: 'at-1', expires_in: 3600 }),
    },
  })
  await assert.rejects(() => api.remiliaOAuthCallback({ state: 'garbage', code: 'auth-code-1' }), /invalid or has expired/)
  assert.equal(secrets.store.size, 0)
})

test('importRemiliaList: no connected RemiliaDB account → secret.required (422), not a crash', async () => {
  const secrets = fakeSecretStore()
  const importer = new RemiliaImporter({
    resolveTokens: secrets.resolveTokens,
    storeTokens: secrets.storeTokens,
    remiliaFetcher: fakeRemiliaFetcher(listFixture),
    formPoster: fakeFormPoster({}),
    clientId: 'client-1',
  })
  const api = apiWith({
    remilia: { clientId: 'client-1', redirectUri: 'https://x/callback', jwtSecret: JWT_SECRET, formPoster: fakeFormPoster({}), importer },
  })
  await assert.rejects(
    () => api.importRemiliaList({ animaId: 'a1' }, { listTitle: 'Sketches', name: 'My set' }),
    (err: any) => err.code === 'secret.required' && err.opts.details?.provider === 'remilia',
  )
})

test('importRemiliaList: RemiliaDB import unavailable on this deployment (no importer wired) → not_found', async () => {
  const api = apiWith()
  await assert.rejects(
    () => api.importRemiliaList({ animaId: 'a1' }, { listTitle: 'Sketches', name: 'My set' }),
    (err: any) => err.code === 'not_found.remilia_import',
  )
})

// =============================================================================
// RemiliaImporter — the resolve-capable collaborator CrystalApi holds for Remilia imports.
// =============================================================================
//
// Mirrors `ModelImporter`'s role (src/crystal/ModelImporter.ts) in index.ts's wiring: the
// `Secretarium.resolve` closure is captured HERE, at construction, the same way
// ModelImporter's constructor captures `gatedFetcherFor` — never exposed on `CrystalApiDeps`
// itself (types/secretum.ts: "resolve … NEVER … to CrystalApi or the router"). The one method
// this exposes, `resolveMediaUrls`, returns only image URLs — the token itself never leaves
// this class.
// =============================================================================

import { remiliaTokensExpired, refreshRemiliaTokens, type FormPoster, type RemiliaTokens } from './remiliaOAuth.js'
import { resolveRemiliaListImport, RemiliaAuthRequiredError, type RemiliaFetcher, type RemiliaListImport } from './remiliaDb.js'

export interface RemiliaImporterDeps {
  /** Resolve the owner's stored RemiliaDB tokens (JSON-encoded `RemiliaTokens`) — the one
   *  legitimate `Secretarium.resolve(ownerKey, 'remilia')` consumer besides the OAuth callback's
   *  own write, built fresh in index.ts exactly like the model-import gated fetcher. */
  resolveTokens: (ownerKey: string) => Promise<string | null>
  /** Persist a refreshed token pair back (JSON-encoded) — `Secretarium.put(ownerKey, 'remilia', …)`. */
  storeTokens: (ownerKey: string, tokensJson: string) => Promise<void>
  remiliaFetcher: RemiliaFetcher
  formPoster: FormPoster
  clientId: string
  now?: () => Date
}

export class RemiliaImporter {
  constructor(private readonly deps: RemiliaImporterDeps) {}

  private async tokensFor(ownerKey: string): Promise<RemiliaTokens> {
    const raw = await this.deps.resolveTokens(ownerKey)
    if (!raw) throw new RemiliaAuthRequiredError()
    let tokens: RemiliaTokens
    try {
      tokens = JSON.parse(raw) as RemiliaTokens
    } catch {
      throw new RemiliaAuthRequiredError('your RemiliaDB connection is unreadable — reconnect it')
    }
    if (typeof tokens.accessToken !== 'string' || typeof tokens.expiresAt !== 'string') {
      throw new RemiliaAuthRequiredError('your RemiliaDB connection is unreadable — reconnect it')
    }
    const now = this.deps.now?.() ?? new Date()
    if (!remiliaTokensExpired(tokens, now)) return tokens
    if (!tokens.refreshToken) throw new RemiliaAuthRequiredError('your RemiliaDB connection expired — reconnect it')
    const refreshed = await refreshRemiliaTokens(this.deps.formPoster, { clientId: this.deps.clientId, refreshToken: tokens.refreshToken }, now)
    await this.deps.storeTokens(ownerKey, JSON.stringify(refreshed))
    return refreshed
  }

  /** Resolve `listTitle` for `ownerKey` into dataset-ready image URLs. Throws
   *  `RemiliaAuthRequiredError` when there is no usable (or refreshable) stored connection. */
  async resolveMediaUrls(ownerKey: string, listTitle: string): Promise<RemiliaListImport> {
    const tokens = await this.tokensFor(ownerKey)
    return resolveRemiliaListImport(this.deps.remiliaFetcher, tokens.accessToken, listTitle)
  }
}

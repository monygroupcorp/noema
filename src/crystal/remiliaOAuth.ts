// =============================================================================
// remiliaOAuth — RemiliaDB sign-in: Authorization Code + PKCE (docs.remilia.net/api/oidc).
// =============================================================================
//
// RemiliaNET Login clients use OIDC Authorization Code with PKCE (S256) and carry NO client
// secret — PKCE is the only proof (docs.remilia.net/api/oidc: "Login … Secret: None"). The
// redirect happens through the user's own browser to our own registered callback URL, never
// through another app on their device (the native/mobile threat PKCE chiefly defends against),
// so the verifier is kept SERVER-SIDE only, inside the signed `state` that we mint and verify
// ourselves — it never appears in a URL the browser carries, improving on the plain
// browser-sessionStorage example the docs show (which has no server to hold it in).
//
// Scope requested is `openid remilia:db.read` — this flow never reads the ID token's identity
// claims (docs.remilia.net/api/oidc: "An app that only calls /api/v1 … reads no identity from
// the ID token"), so no nonce/ID-token validation is implemented; only the access/refresh
// token pair from the token response is kept.
// =============================================================================

import jwt from 'jsonwebtoken'
import { randomBytes, createHash } from 'node:crypto'

const STATE_TYP = 'remilia-oauth-state' as const

/** State lifetime (seconds) — long enough to complete a RemiliaNET login, short enough to blunt replay. */
export const DEFAULT_REMILIA_STATE_TTL_SECONDS = 10 * 60

export const REMILIA_ISSUER = 'https://www.remilia.net/oidc/realms/remilia'
export const REMILIA_AUTHORIZATION_ENDPOINT = `${REMILIA_ISSUER}/protocol/openid-connect/auth`
export const REMILIA_TOKEN_ENDPOINT = `${REMILIA_ISSUER}/protocol/openid-connect/token`
export const REMILIA_API_BASE = 'https://www.remilia.net/api/v1'
export const REMILIA_SCOPE = 'openid remilia:db.read'

function base64url(bytes: Buffer): string {
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export interface RemiliaOAuthState {
  /** Opaque, signed state — echoed verbatim by RemiliaNET on the callback redirect. */
  state: string
  /** The S256 PKCE challenge of the (state-embedded) verifier — goes in the authorize URL. */
  codeChallenge: string
}

/** Mint the authorize-request state for `animaId` (the noema account connecting RemiliaDB). */
export function mintRemiliaOAuthState(
  animaId: string,
  jwtSecret: string,
  ttlSeconds = DEFAULT_REMILIA_STATE_TTL_SECONDS,
): RemiliaOAuthState {
  const verifier = base64url(randomBytes(32))
  const codeChallenge = base64url(createHash('sha256').update(verifier).digest())
  const state = jwt.sign({ typ: STATE_TYP, animaId, verifier }, jwtSecret, { expiresIn: ttlSeconds })
  return { state, codeChallenge }
}

export interface VerifiedRemiliaOAuthState {
  animaId: string
  verifier: string
}

/** Verify a callback's `state` → the animaId that started it + its PKCE verifier, or `null`
 *  if the state is missing, malformed, unsigned by us, or expired. */
export function verifyRemiliaOAuthState(state: unknown, jwtSecret: string): VerifiedRemiliaOAuthState | null {
  if (typeof state !== 'string' || !state) return null
  try {
    const payload = jwt.verify(state, jwtSecret)
    if (typeof payload === 'string' || payload.typ !== STATE_TYP) return null
    if (typeof payload.animaId !== 'string' || typeof payload.verifier !== 'string') return null
    return { animaId: payload.animaId, verifier: payload.verifier }
  } catch {
    return null
  }
}

/** The authorize-redirect URL the browser is sent to. */
export function buildRemiliaAuthorizeUrl(params: {
  clientId: string
  redirectUri: string
  state: string
  codeChallenge: string
}): string {
  const q = new URLSearchParams({
    client_id: params.clientId,
    response_type: 'code',
    redirect_uri: params.redirectUri,
    scope: REMILIA_SCOPE,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
  })
  return `${REMILIA_AUTHORIZATION_ENDPOINT}?${q.toString()}`
}

/** A refused OAuth exchange — an expired/invalid state, or a non-OK token-endpoint response. */
export class RemiliaOAuthError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'RemiliaOAuthError'
    if (status !== undefined) this.status = status
  }
}

/** The token-endpoint seam — an x-www-form-urlencoded POST. Injected (real impl below; fake in tests). */
export interface FormPoster {
  postForm(url: string, body: Record<string, string>): Promise<unknown>
}

/** The real poster — global fetch (Node 18+). Throws `RemiliaOAuthError` on a non-OK response. */
export const httpFormPoster: FormPoster = {
  async postForm(url: string, body: Record<string, string>): Promise<unknown> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    })
    const text = await res.text()
    if (!res.ok) throw new RemiliaOAuthError(`RemiliaDB token endpoint refused the request: ${res.status} ${text}`, res.status)
    return text ? JSON.parse(text) : {}
  },
}

export interface RemiliaTokens {
  accessToken: string
  refreshToken?: string
  /** Absolute expiry — derived from the token response's `expires_in` at the time it was minted. */
  expiresAt: string
}

function tokensFromResponse(raw: unknown, now: Date): RemiliaTokens {
  const r = (raw ?? {}) as Record<string, unknown>
  const accessToken = typeof r.access_token === 'string' ? r.access_token : undefined
  if (!accessToken) throw new RemiliaOAuthError('RemiliaDB token response carried no access_token')
  const expiresIn = Number(r.expires_in)
  const ttlMs = (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 15 * 60) * 1000
  return {
    accessToken,
    ...(typeof r.refresh_token === 'string' ? { refreshToken: r.refresh_token } : {}),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
  }
}

/** Exchange an authorization code (+ its PKCE verifier) for tokens. No client secret — see header. */
export async function exchangeRemiliaCode(
  poster: FormPoster,
  params: { clientId: string; code: string; redirectUri: string; codeVerifier: string },
  now: Date = new Date(),
): Promise<RemiliaTokens> {
  const raw = await poster.postForm(REMILIA_TOKEN_ENDPOINT, {
    grant_type: 'authorization_code',
    client_id: params.clientId,
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  })
  return tokensFromResponse(raw, now)
}

/** Renew an access token with the most recent refresh token. */
export async function refreshRemiliaTokens(
  poster: FormPoster,
  params: { clientId: string; refreshToken: string },
  now: Date = new Date(),
): Promise<RemiliaTokens> {
  const raw = await poster.postForm(REMILIA_TOKEN_ENDPOINT, {
    grant_type: 'refresh_token',
    client_id: params.clientId,
    refresh_token: params.refreshToken,
  })
  return tokensFromResponse(raw, now)
}

/** True once `tokens` is at (or within `skewMs` of) its recorded expiry. */
export function remiliaTokensExpired(tokens: RemiliaTokens, now: Date = new Date(), skewMs = 30_000): boolean {
  return new Date(tokens.expiresAt).getTime() - skewMs <= now.getTime()
}

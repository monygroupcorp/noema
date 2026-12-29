// =============================================================================
// ApiError — the request-error plane of the API (EPIC error taxonomy).
// =============================================================================
//
// Two planes: REQUEST errors (the call was bad/unauthorized/un-admittable) carry
// an `ApiError` → HTTP 4xx/5xx + `{ error: { code, message, retryable?, … } }`.
// RUN failures (an admitted run that failed executing) are NOT ApiErrors — they
// surface as a `Run` with `status:'failed', failure:{code}` (see runProjection).
//
// `code` is a stable, append-only string (`category.specific`) the agent branches
// on; `httpStatus` is the class; `retryable`/`retryAfter` let agents auto-backoff.

export interface ApiErrorBody {
  code: string
  message: string
  retryable?: boolean
  retryAfter?: number
  details?: Record<string, unknown>
}

export interface ApiErrorOpts {
  /**
   * This refusal is an ordinary answer, not an operator concern: the caller asked a reasonable
   * question and "no" is simply what is true. Read only by the router's logging, never
   * serialized — a caller has no use for it and it is not part of the published surface.
   *
   * Every 4xx is otherwise logged at `warn`, which is right for a refusal that might mean
   * something is wrong and wrong for one that is just traffic. `GET /v1/me/partner` answers 404
   * to every user who is not a partner — the dashboard asks on every load and branches on the
   * code — and those sixty a day were the single largest source of warns in the log.
   */
  expected?: boolean
  retryable?: boolean
  retryAfter?: number
  details?: Record<string, unknown>
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus: number,
    readonly opts: ApiErrorOpts = {},
  ) {
    super(message)
    this.name = 'ApiError'
  }

  /** The wire body under the `error` key: `{ error: <this.toBody()> }`. */
  toBody(): ApiErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.opts.retryable !== undefined ? { retryable: this.opts.retryable } : {}),
      ...(this.opts.retryAfter !== undefined ? { retryAfter: this.opts.retryAfter } : {}),
      ...(this.opts.details ? { details: this.opts.details } : {}),
    }
  }
}

/** Convenience constructors for the common request-error codes. Add more as the
 *  surface grows — codes are append-only (never repurpose one). */
export const Errors = {
  authMissing: () => new ApiError('auth.missing', 'No credential provided', 401),
  authInvalid: (message = 'Invalid or expired credential') => new ApiError('auth.invalid', message, 401),
  authForbidden: (message = 'Not permitted') => new ApiError('auth.forbidden', message, 403),
  inputMalformed: (message = 'Malformed request body') => new ApiError('input.malformed', message, 400),
  invalidAditus: (details?: Record<string, unknown>) =>
    new ApiError('input.invalid_aditus', 'Inputs do not match the flow schema', 422, { details }),
  /**
   * A value that violates the legality its port DECLARES (`Porta.min/max/step`, noema-396) — as
   * distinct from a key the flow does not declare at all. Same code, because both are the same
   * fact ("these inputs do not match this flow's schema") and codes are append-only; the message
   * is the one that differs, because the whole point is that the caller is told the rule instead
   * of discovering it 28 minutes into a paid run.
   */
  aditusOutOfRange: (porta: string, regula: string, value?: number) =>
    new ApiError(
      'input.invalid_aditus',
      `Input '${porta}' must be ${regula}${value !== undefined ? ` — got ${value}` : ''}`,
      422,
      { details: { porta, regula, ...(value !== undefined ? { value } : {}) } },
    ),
  notFoundFlow: (id: string) => new ApiError('not_found.flow', `Flow '${id}' not found`, 404),
  notFoundFundamentum: (id: string) => new ApiError('not_found.fundamentum', `Fundamentum '${id}' not found`, 404),
  notFoundStudio: (id: string) => new ApiError('not_found.studio', `Studio '${id}' not found`, 404),
  conflictSlug: (slug: string) => new ApiError('conflict.slug_taken', `The slug '${slug}' is already taken`, 409),
  /** The same work is already running, and a second run of it would hold a second
   *  reservation against it for as long as it lived. 409 — a fact about the caller's own
   *  resource rather than a server fault, so it must not be masked as `internal.error`.
   *  Retryable: the request succeeds once the running one ends. */
  conflictRunInFlight: (message: string, details?: Record<string, unknown>) =>
    new ApiError('conflict.run_in_flight', message, 409, { retryable: true, ...(details ? { details } : {}) }),
  notFoundRun: (id: string) => new ApiError('not_found.run', `Run '${id}' not found`, 404),
  notFoundCollection: (id: string) => new ApiError('not_found.collection', `Collection '${id}' not found`, 404),
  notFoundTeam: (id: string) => new ApiError('not_found.team', `Team '${id}' not found`, 404),
  notFoundProject: (id: string) => new ApiError('not_found.project', `Project '${id}' not found`, 404),
  notFoundEdition: (id: string) => new ApiError('not_found.edition', `Edition '${id}' not found`, 404),
  notFoundModel: (id: string) => new ApiError('not_found.model', `Model '${id}' not found`, 404),
  /** A pinned model (id | slug | trigger) could not be resolved to a registered model at the run
   *  boundary. 422 — the request is well-formed but references a model that does not exist / is not
   *  accessible; NOT an internal error (this replaces the Compiler's misleading `model 'undefined'`
   *  500). (noema-113) */
  modelNotResolved: (token: string) =>
    new ApiError('input.model_not_resolved', `pinned model "${token}" is not a registered/accessible model`, 422),
  /** A pinned model resolved to a PRIVATE model the caller does not own — a visibility refusal, not a
   *  malformed request. 403. A pin must not bypass access control. (noema-113) */
  modelForbidden: (token: string) =>
    new ApiError('auth.forbidden', `pinned model "${token}" is not accessible`, 403),
  notFoundTabula: (id: string) => new ApiError('not_found.tabula', `Tabula '${id}' not found`, 404),
  /** A Tabula's graph can't compile to a Modus — a cycle, a mismatched port wire, a node
   *  pointing at an unknown modus, or an empty graph. `details.vinculumId` names the
   *  offending wire when the failure is wire-specific (cycle/mismatch). */
  tabulaGraphInvalid: (message: string, details?: { code: string; vinculumId?: string }) =>
    new ApiError('input.invalid_graph', message, 400, { ...(details ? { details } : {}) }),
  /** A model can't be promoted to the public (commercial) catalog under its license. Private use is
   *  unaffected. 403 — a policy refusal, not a malformed request. */
  licenseRestricted: (message: string) => new ApiError('license.restricted', message, 403),
  /** The flow itself (or one reached through a composite step or a saved-from parent — see
   *  `GenerationHold.heldVerdict`) is held off public serving (`Modus.disabled`) pending an
   *  operator decision, independent of its licence terms. 403, not retryable: naming the flow
   *  more precisely or accepting terms cannot change the answer. */
  flowHeld: (modusId: string) => new ApiError('generation.flow_held', `Flow '${modusId}' is not available to run right now.`, 403, { retryable: false, details: { modusId } }),
  /** A weight the flow bakes into its `intellae` (directly, or via a composite/fork lineage) is
   *  held off public serving (`Intella.disabled`). Same posture as `flowHeld`, named at the model
   *  instead of the flow that carries it. */
  modelHeld: (intellaId: string) => new ApiError('generation.model_held', `Model '${intellaId}' is not available to run right now.`, 403, { retryable: false, details: { intellaId } }),
  /** A flow's composite/fork lineage ran past the walk bound before it could confirm no step or
   *  parent is held — fails CLOSED, the mirror of `terms.unknown`: a lineage too long to finish
   *  reading is never taken to be clear. */
  generationHoldUnresolved: () => new ApiError('generation.hold_unresolved', 'This flow’s composition could not be fully checked for a generation hold, so it cannot run.', 503, { retryable: false }),
  /** A training run names a base model (`aditus.baseModel`) held off training, same posture as
   *  `flowHeld`/`modelHeld` — a held base covers a NEW LoRA trained on it exactly as it covers
   *  an already-seeded one. 403, not retryable: no caller input changes a held base's answer. */
  trainingBaseHeld: (baseModel: string) => new ApiError('generation.training_base_held', `Training on base '${baseModel}' is not available right now.`, 403, { retryable: false, details: { baseModel } }),
  /** A prompt was refused by the input CSAM guard. 403 — a policy refusal, not a malformed request. */
  contentRefused: (message: string) => new ApiError('content.refused', message, 403),
  /**
   * The flow carries upstream licence terms (`Modus.useTerms`) the caller has not accepted at
   * the current version. 403 with everything a client needs to show the terms and record the
   * acceptance in place: the terms id, the version, and where the published text is. NOT
   * retryable as-is — the same request succeeds once the caller accepts.
   */
  termsRequired: (terms: { id: string; versio: string; nomen: string; href: string; licenseHref: string }) =>
    new ApiError(
      'terms.required',
      `This flow runs under the ${terms.nomen}. Read and accept them at ${terms.href} before running it.`,
      403,
      { retryable: false, details: { terms: terms.id, versio: terms.versio, nomen: terms.nomen, href: terms.href, licenseHref: terms.licenseHref } },
    ),
  /** The flow declares licence terms this deployment publishes no text for — nothing the caller
   *  could accept, so nothing that can run. A server-side configuration fault, named as such. */
  termsUnknown: (id: string) =>
    new ApiError('terms.unknown', `This flow names terms '${id}' that are not published here, so it cannot run.`, 503, { retryable: false, details: { terms: id } }),
  /** The caller is suspended under a flow's licence terms after repeated confirmed violations. */
  termsSuspended: (terms: { id: string; nomen: string }) =>
    new ApiError(
      'terms.suspended',
      `Your access to flows under the ${terms.nomen} is suspended after repeated violations of them.`,
      403,
      { retryable: false, details: { terms: terms.id } },
    ),
  /** The caller's origin (Cloudflare's `cf-ipcountry`) falls inside a territory the flow's
   *  upstream licence excludes (`UseTerms.excludedTerritories`) — e.g. MiniMax H3's licence
   *  does not extend to the EU, UK or Republic of Korea. NOT retryable: the request cannot
   *  succeed from this origin regardless of how many times it is sent. */
  territoryExcluded: (country: string, terms: { id: string; nomen: string } = { id: 'unknown', nomen: 'its licence' }) =>
    new ApiError(
      'territory.excluded',
      `This flow runs under the ${terms.nomen}, which does not extend to your origin (${country}).`,
      403,
      { retryable: false, details: { terms: terms.id, country } },
    ),
  /** A gated model import needs a connected BYO secret for `provider` (Civitai/HF). 422 — the request
   *  is well-formed but a precondition (a connected token) is unmet. `details.provider` drives the
   *  frontend deep-link to Profile → Connected accounts (BYO-secrets F2). */
  secretRequired: (provider: string, message?: string) =>
    new ApiError('secret.required', message ?? `Connect a ${provider} token to import this gated model`, 422, { details: { provider } }),
  notFoundAdapter: (key: string) => new ApiError('not_found.adapter', `Publication destination '${key}' is not available`, 404),
  notFoundPartnerRequest: (id: string) => new ApiError('not_found.partner_request', `Partner request '${id}' not found`, 404),
  /** A partner request PATCH targets a request that already has a decision (approved/declined).
   *  Refused rather than re-run — re-approving would risk minting a SECOND API key for the
   *  same request, and an already-issued key is never re-shown (show-once). */
  conflictAlreadyDecided: (id: string, status: string) =>
    new ApiError('conflict.already_decided', `Partner request '${id}' was already ${status}`, 409),
  /** The caller has never filed a partner request under this account. Distinct from
   *  `notFoundPartner`: that one means "not an approved partner", which is also true of
   *  someone waiting on review. This one means there is nothing to wait on. Shares the
   *  `not_found.partner_request` code with the by-id variant above — same resource, and the
   *  dashboard branches on the code, not on which lookup missed. */
  notFoundOwnPartnerRequest: () =>
    new ApiError('not_found.partner_request', 'No partner request found for this account', 404, { expected: true }),
  /** No `Partner` record for the caller's animaId, OR one exists but is `status: 'revoked'` —
   *  both look identical from the caller's side: "you don't have partner access". */
  /** Personal-key management was attempted with an API key (or with no account at all). Keys are
   *  minted and revoked from a signed-in session only, so a leaked key cannot mint its own
   *  replacements or revoke the holder's other keys. */
  personalKeyNeedsSession: () =>
    new ApiError('auth.forbidden', 'API keys are managed from a signed-in session, not with an API key', 403),
  /** The account already holds the most live personal keys it may. 409: the caller fixes it by
   *  revoking one. */
  conflictTooManyApiKeys: (max: number) =>
    new ApiError('conflict.too_many_api_keys', `This account already holds ${max} live API keys — revoke one before minting another`, 409, { details: { max } }),
  /** No live personal key with this prefix on the caller's account. A foreign key and a missing
   *  one are the same answer. */
  notFoundApiKey: (prefix: string) => new ApiError('not_found.api_key', `No live API key '${prefix}' on this account`, 404),
  notFoundPartner: () => new ApiError('not_found.partner', 'No partner record found for this account', 404, { expected: true }),
  /** The caller is an approved partner but has not signed the CURRENT API Customer Agreement, so
   *  no key can be issued. 422 — the request is well-formed and a precondition is unmet, which is
   *  the caller's to fix (sign at `POST /v1/me/partner/contract`). `details.version` is the version
   *  that needs signing, so a client can link straight to it rather than guess. */
  partnerContractUnsigned: (version: string) =>
    new ApiError('partner.contract_unsigned', `The API Customer Agreement (version ${version}) must be signed before a key is issued`, 422, { details: { version } }),
  /** The caller is an approved partner with a signed agreement but no billing account, so there is
   *  nowhere to send the invoice the key would run up. 422, same reasoning as above. */
  partnerBillingRequired: () =>
    new ApiError('partner.billing_required', 'A billing account must be on file before a key is issued', 422),
  /** No invoice with this id belongs to the caller. A foreign invoice and a missing one are the
   *  same answer — an invoice id must not confirm another customer's billing exists. */
  notFoundPartnerInvoice: (id: string) => new ApiError('not_found.partner_invoice', `Invoice '${id}' not found`, 404),
  /** An invoice already exists for this partner and period. 409: the period is billed once, and
   *  re-issuing goes through voiding the first invoice, deliberately. */
  conflictPeriodAlreadyBilled: (animaId: string, period: string) =>
    new ApiError('conflict.period_already_billed', `A period is billed once — ${animaId} already has an invoice covering ${period}`, 409),
  /** Payment was requested for an invoice that is not open — already paid, or voided. 409: the
   *  request is fine and the resource's state refuses it. */
  conflictInvoiceNotOpen: (id: string, status: string) =>
    new ApiError('conflict.invoice_not_open', `Invoice '${id}' is ${status} and cannot be paid`, 409),
  notFoundQuerela: (id: string) => new ApiError('not_found.querela', `Report '${id}' not found`, 404),
  /**
   * NOT retryable, said out loud. A balance that cannot cover a reservation is a terminal
   * answer to THIS request: nothing the caller can do by asking again changes it, only funding
   * the account does. Left unsaid, the field is simply absent from the body and an automated
   * caller has nothing to read — which is how one zero-balance client produced 58 refused runs
   * in ten seconds. `retryable: false` is the contract telling it to stop.
   */
  insufficientSigna: (details?: Record<string, unknown>) =>
    new ApiError('economy.insufficient_signa', 'Balance cannot cover the reservation', 402, { retryable: false, details }),
  capTooLow: (details?: Record<string, unknown>) =>
    new ApiError('economy.cap_too_low', 'maxImpetus is below the estimated reservation', 422, { details }),
  /** No GPU capacity could be procured for a studio (provision failed / no pods). Retryable. */
  capacityNoPods: (details?: Record<string, unknown>) =>
    new ApiError('capacity.no_pods', 'No GPU capacity available to provision a studio', 503, { retryable: true, retryAfter: 30, ...(details ? { details } : {}) }),
  /** The deployment has no studio-provisioning rail wired (no Procurator). */
  studioUnavailable: () => new ApiError('internal.unavailable', 'Studio provisioning is not available on this deployment', 503, { retryable: true }),
  depositUnavailable: () => new ApiError('internal.unavailable', 'Deposit pricing is not available on this deployment (no price oracle configured)', 503, { retryable: true }),
  reportUnavailable: () => new ApiError('internal.unavailable', 'The revenue report is not available on this deployment (no revenue book configured)', 503, { retryable: true }),
  /** The fiat (Stripe) funding rail is not configured on this deployment (missing keys / stores). */
  paymentsUnavailable: () => new ApiError('internal.unavailable', 'Fiat payments are not available on this deployment (Stripe is not configured)', 503, { retryable: true }),
  /** No `PartnerStore` wired into this deployment's router — distinct from `notFoundPartner`
   *  (the store IS wired and simply has no record for this caller). */
  partnerDirectoryUnavailable: () => new ApiError('internal.unavailable', 'The partner directory is not available on this deployment', 503, { retryable: true }),
  /** A modus's `ministerium` has no `Cursor` registered for it — a deployment-configuration
   *  gap (e.g. no API key configured for that provider), not a caller mistake. */
  ministeriumUnavailable: (ministerium: string | undefined) =>
    new ApiError('internal.unavailable', `No execution backend is configured for ministerium '${ministerium}' on this deployment`, 503, { retryable: true, details: { ministerium } }),
  priceUnavailable: (message = 'Could not price this asset — it is not supported or has no available price') => new ApiError('deposit.price_unavailable', message, 422),
  /** Account erasure is globally disabled on this deployment (feature flag off). Only reachable
   *  by an authenticated caller — the flag state is never revealed to an anonymous caller. */
  erasureNotImplemented: () => new ApiError('feature.not_implemented', 'Account erasure is not enabled on this deployment', 501),
  internal: (message = 'Internal error') => new ApiError('internal.error', message, 500, { retryable: true }),
  /** A partner API key was used against Collections, which dispatch many runs through a path the
   *  B2B meter is not wired into yet. Refused rather than served uncounted: the agreement's own
   *  section 6 promises every call is metered, and a key must never generate in a way that breaks
   *  that promise. `POST /v1/runs` (and `run_flow` over MCP) are metered and stay available. */
  partnerCollectionsUnmetered: () =>
    new ApiError(
      'partner.unmetered_surface',
      'Collections are not yet metered for partner API keys — use POST /v1/runs instead',
      403,
      { retryable: false },
    ),
} as const

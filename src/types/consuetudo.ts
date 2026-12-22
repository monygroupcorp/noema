// =============================================================================
// CONSUETUDO — an account's established defaults (the "platform preferences" slot)
// =============================================================================
//
// "consuetudo" = custom, habit, established usage (Latin, 3rd decl. fem.;
// gen. pl. consuetudinum). A user's habitual way of working — settings that
// travel WITH the account across every surface (Telegram, web, API), not a
// per-adapter setting. THE one owner-keyed account-state home (ADR-0003), made
// anon-capable (AuctorKey, not anima-only) so it works for anonymous callers the
// identified-only Anima/Persona cannot. Its charter is deliberately "all owner-
// keyed preferences share one home" — spanning both how a user GENERATES
// (defaults) and how they PRESENT (skin), rather than spawning a new noun per
// concern (crystal-first: minimize surface).
//
// Four occupants, all owner-keyed by AuctorKey (animaId for identified users,
// commitment for anonymous):
//
//   1. verb→flow rebinds. A canon verb (`make`, `chat`) has a platform default
//      (CANON_VERBS); an owner may rebind it to a different modus via
//      `/bind <verb> <slug>`. `resolve` returns the override or `undefined`
//      (fall through to the platform default). `listBindings` reads them all.
//
//   2. affines — per-modus input affinities (re-homed from `Anima.affines`). The
//      owner's default input overrides for a specific flow:
//      `{ [inputKey]: overrideValue }`. The cast-time precedence the resolver
//      names is "cast-time input > affines > generatio > modus defaults"; affines
//      are this account-level, anon-capable tier. (Previously a required field on
//      the Anima record, never read; moved here so all owner-keyed preferences
//      share one home — ADR-0003.)
//
//   3. generatio — cross-cutting generation defaults (style, negative prompt, …),
//      applied at cast time UNDER affines (see `applyAccountDefaults`).
//
//   4. appearance — the owner's presentation skin (avatar/accent/look). NOT a
//      generation default — a distinct kind of owner-keyed preference that lives
//      here for the same reason (one anon-capable home), not on the web Profile
//      alone. The generation path never reads it.
// =============================================================================

import type { AuctorKey } from '../flow/types.js'

/**
 * Appearance — the owner's presentation "skin" (the web Profile screen). Owner-keyed
 * like every other consuetudo occupant, so it works for anonymous (commitment) callers
 * too — the frontend identity is anon-first, so this could NOT live on the identified-
 * only Anima/Persona. All URLs are our-hosted (R2) or BYO.
 */
export interface Appearance {
  avatarUrl?: string
  bannerUrl?: string
  backgroundUrl?: string
  /** One signal color (hex). */
  accent?: string
  /** Signature look — a UI-validated tag ('clean' | 'n64' | 'vapor' | 'editorial'). */
  look?: string
}

/**
 * Generatio — the owner's cross-cutting generation defaults (the web Preferences
 * screen), applied at cast time under the affines precedence chain. Distinct from
 * `affines` (which are PER-modus input overrides); these apply across commands.
 */
export interface Generatio {
  /** Prepended to the prompt when the flow has a prompt input and none is style-set. */
  style?: string
  /** Fills a flow's negative-prompt input when the caller didn't provide one. */
  negativePrompt?: string
  /** Preferred output encoding — stored; applied by the runner where supported. */
  outputFormat?: string
  /** Telegram delivery shape — consumed by the Telegram adapter, not the web run path. */
  telegramDeliverAs?: 'album' | 'individual'
  /** Models (intellaId) auto-applied as pinnedModels on every run (unless overridden). */
  autoApplyModels?: string[]
  /** Default project (Provincia id) new work files into ("land in project", web Preferences).
   *  Stored here so the choice travels across web · Telegram · API; cast-time auto-filing is
   *  the marked next step (like the other applied-where-supported fields above). */
  defaultProjectId?: string
  /** Adult ("spicy") mode toggle (noema-091). When ON — and a one-time 18+ attestation is on file
   *  (`ageAttestation`) — the platform permits `contentRating`-adult models in selection, routes the
   *  concierge's chat/LLM reasoning to willing OpenRouter models (`crystal/spicyRouting`), and relaxes
   *  SFW-forcing default negatives. Default-absent reads as OFF everywhere (the safe default). Anon-
   *  capable (keyed by AuctorKey). NEVER read by any CSAM/moderation gate — enforced mechanically by
   *  `tests/unit/architecture/spicyModeBoundary.test.ts`. */
  spicyMode?: boolean
  /** One-time 18+ self-attestation (noema-091) — a self-declared click-through fact, NOT KYC/ID
   *  verification (Civitai/industry standard). Required on file before `spicyMode` may be enabled
   *  (`CrystalApi.setGeneratio` rejects `spicyMode: true` with no attestation). Keyed by the same
   *  anon-capable AuctorKey that owns `spicyMode`, so it works for anon (Bursa/commitment) and named
   *  (Anima) callers alike. */
  ageAttestation?: { attestedAt: number }
  /** Upstream licence terms the caller has accepted, by terms id (`crystal/useTerms.ts`), each
   *  with the version accepted. A flow declaring `useTerms` runs only for a caller whose entry
   *  matches the current version. Written ONLY by `CrystalApi.acceptUseTerms`: a Preferences
   *  replace can neither set nor clear it, so acceptance is always a deliberate act on the
   *  terms themselves. Anon-capable, keyed like `ageAttestation`. */
  termsAccepted?: Record<string, { versio: string; acceptedAt: number }>
  /** Private generation (noema-347). When ON, the outputs of NEW runs are written to a dedicated
   *  bucket with no public binding; the run record stores an opaque marker instead of a URL, and
   *  the owner reads them through short-lived presigned links. Default-absent reads as OFF
   *  everywhere (outputs are public), and the setting is forward-only — objects already written
   *  stay where they are. Anon-capable (keyed by AuctorKey). Enabling requires the deployment to
   *  have a private-outputs bucket configured; without one the write is refused rather than
   *  silently downgraded to the public bucket. */
  privateOutputs?: boolean
  /** Short lines the concierge remembers about this caller between threads (the author ladder).
   *  Proposed by the agent as a turn-end delta and applied CLIENT-side through the same
   *  `PUT /v1/me/generatio` the Preferences screen uses — nothing writes them on the agent's
   *  behalf. Listed and editable on /preferences, capped at `MEMORY_NOTES_MAX` lines of
   *  `MEMORY_NOTE_MAX_CHARS` each (re-enforced in `CrystalApi.setGeneratio`, so the ceiling
   *  holds against any caller), and — because they live here, on the anon-capable Generatio in
   *  `consuetudines` — hard-deleted with the account by `MeEraser`. */
  memoryNotes?: string[]
  /** Default dataset (Dataset id) a Telegram photo collects into, and the account sees/changes
   *  via `/dataset` (noema/telegram-photos-into-a-dataset). Mirrors `defaultProjectId`'s shape
   *  for the same reason: the choice travels across web · Telegram · API. Absent -> no default
   *  yet; `ensureDefaultDataset` mints one (and sets this) the first time collecting needs it. */
  defaultDatasetId?: string
  /** Telegram "collecting" mode (noema/telegram-photos-into-a-dataset). When ON, a bare photo
   *  sent to an idle private chat is downloaded into our own storage and appended to
   *  `defaultDatasetId` (minting it first if unset) instead of being silently dropped.
   *  Default-absent reads as OFF everywhere — a bare photo must not silently change meaning.
   *  Telegram-only today (`/collect`); the web Preferences screen does not surface either this
   *  or `defaultDatasetId`, so `CrystalApi.setGeneratio` preserves both across a wholesale
   *  Preferences replace the same way it preserves `ageAttestation`. */
  collecting?: boolean
  /** Keep this run's pod warm after it finishes, so the owner's next run skips the cold
   *  start (first-image-honest-wait). Default-absent reads as OFF — no spend beyond a run
   *  the owner asked for without their yes. Read once per dispatch, at the same site that
   *  resolves `privateOutputs` (`RunPodCursor.run`), and rides the job's `ProvisioningContext`
   *  as `keepWarmAfterRun` so it can ADD a warm-park on top of the deployment's own
   *  `RUNPOD_KEEP_WARM` policy without ever turning one off. Anon-capable (keyed by AuctorKey). */
  keepWarmAfterRun?: boolean
}


/** Longest single concierge memory note. A note is a line a person skims on /preferences,
 *  not a paragraph. */
export const MEMORY_NOTE_MAX_CHARS = 200

/** Hard ceiling on memory notes kept for one caller; the oldest fall off first. */
export const MEMORY_NOTES_MAX = 20

/** One verb→modus binding row (for the read side — `listBindings`). */
export interface Binding { verb: string; modusId: string }

/**
 * Consuetudinum — an account's owner-keyed established defaults + presentation:
 * verb→flow rebinds, per-modus input affines, cross-cutting generation prefs, and
 * the profile appearance. All keyed by AuctorKey (anon-capable — ADR-0003).
 *
 * One implementation: MongoConsuetudinum (keyed by AuctorKey). MemoryConsuetudinum
 * backs the hermetic tests.
 */
export interface Consuetudinum {
  /** The owner's bound modusId for a verb, or undefined if unbound. */
  resolve(owner: AuctorKey, verb: string): Promise<string | undefined>
  /** Persist (upsert) the owner's verb→modusId binding. */
  bind(owner: AuctorKey, verb: string, modusId: string): Promise<void>
  /** Every verb→modus override the owner has set (the read side of `bind`). */
  listBindings(owner: AuctorKey): Promise<Binding[]>

  /** The owner's input affinities for a modus (`{ inputKey: value }`), or undefined if none. */
  resolveAffines(owner: AuctorKey, modusId: string): Promise<Record<string, unknown> | undefined>
  /** Persist (upsert/replace) the owner's per-modus input affinities. */
  setAffines(owner: AuctorKey, modusId: string, affines: Record<string, unknown>): Promise<void>

  /** The owner's presentation skin, or undefined if unset. */
  resolveAppearance(owner: AuctorKey): Promise<Appearance | undefined>
  /** Persist (upsert/replace) the owner's appearance. */
  setAppearance(owner: AuctorKey, appearance: Appearance): Promise<void>

  /** The owner's cross-cutting generation defaults, or undefined if unset. */
  resolveGeneratio(owner: AuctorKey): Promise<Generatio | undefined>
  /** Persist (upsert/replace) the owner's generation defaults. */
  setGeneratio(owner: AuctorKey, generatio: Generatio): Promise<void>
}

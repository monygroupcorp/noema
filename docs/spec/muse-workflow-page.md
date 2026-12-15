# Muse — the workflow page (goal: b2b-philosophy-and-workflow-pages, clauses 2–3)

**Status:** found, not built — this document specifies an existing, already-shipped page
against the goal's own wording, rather than designing a new one. Clause 1 of this goal (a
philosophy/principles page) was separately retired by rth's 2026-11-25 rulings; this document
does not reopen that and is scoped to clauses 2 and 3 only, which are about a real, monetized
workflow page, not about restating noema's north star.

## The workflow, named

**Muse** (`/datasets/:id/muse`, `src/platforms/web/app/src/screens/Muse.tsx`). It is already on
`main`, already shipped as noema's named flagship (`muse-is-the-jewel`, decisions.log
2026-11-20), and already live on production (`noema.art`'s `/v1/data/muse/*` routes answer
401 — present and auth-gated — per the 2026-11-20 launch-bug-intake finding; staging trails
behind on an unrelated deploy-freshness issue tracked separately as `muse-runs-are-failing`).

Muse is a t2i (`make`) generation session built around a deck of reusable prompt fragments
(the "floor"), rather than a single prompt box. It is the involved, iterative workflow this
goal's clause 2 describes: free exploration of the prompt space, paid firing of the pieces
worth paying for, and a path from a pile of pieces to one curated collection.

## The steps the user iterates

1. **Compose the floor** — add fragments by category (subject, setting, style, palette,
   lighting, mood, …) manually or from a decomposed moodboard image/dataset
   (`DecomposeSteps.tsx`, `MuseDecomposeCursor`). Free — reaches no model.
2. **Roll and mine, for free** — `rollFragments`/`varyFrom` (`src/crystal/muse/sampler.ts`,
   `src/platforms/web/app/src/lib/muse/mining.ts`) draw independent prompts from the floor, or
   vary neighbours of one the user liked. **Lock** the fragments that are working, **vary** the
   rest, and every roll is kept in a navigable ancestry tree — no run, no provider, no credit
   touched in this step (`mining.ts:11-16`).
3. **Pick the nozzle** — choose which `make`-genus flow fires the prompt (`flux-schnell`,
   `sd1-5`, …), optionally stacking a LoRA with its own trigger word and weight
   (`ignition.ts`, `LoraPanel.tsx`). This is the only place a model gets attached; a fragment's
   own trigger word is never auto-pinned (`ignitionRequest`, `ignition.ts:49-61`).
4. **Fire** — launch one piece or a stream of them (`launch.ts`). Each piece is quoted before
   it runs and is the moment credit is actually spent: `POST /v1/runs` with
   `{modusId, aditus:{prompt}}`, reserved against the caller's `Signum` balance and settled to
   the metered actual afterward (see *Credit cost per run* below).
5. **Steer mid-stream** — a short natural-language instruction
   (`POST /v1/data/muse/sessions/:id/steer`) reweights or swaps fragments on the floor without
   restarting the session; the next pieces fire from the adjusted draw.
6. **Judge and keep** — each settled piece is kept, re-rolled away, or weighted
   (`usePieceSettlement.ts`, `RollFragments.tsx`); the floor sheet (`FloorSheet.tsx`) shows
   every fragment still live or turned off, reversibly.
7. **Repeat 2–6** until the stream is stopped by the user, by three consecutive failures, or
   by the balance running out (`nextPieceDecision`, `launch.ts:224-232`) — the funds check is
   re-read live against the current balance on every piece, never a stale one taken at launch.
8. **Promote** — `POST /v1/data/muse/sessions/:id/promote` turns the kept pieces into a draft
   `Collectio`: the "really great output" clause 2 asks for is this curated set, reached only
   by paying for and iterating through the pieces that did not make the cut.

## Credit cost per run

Every fired piece is a priced `Actum` under the existing credit system — nothing muse-specific
was added to the ledger. A piece's price is a **quote (upper-bound reservation)**, debited as a
hold against the caller's `Signum` balance before dispatch (`ActumInceptor.initiate`,
`src/execution/ActumInceptor.ts:66`; `InsufficientFundsError` → HTTP 402
`economy.insufficient_signa` if short, `src/allocutio/api/crystalApi/runs.ts`), and **settled
down to the metered pod-time actually used** once the piece completes
(`Signorum.settle`, `src/crystal/MongoSignorum.ts:432`) — the reservation is a ceiling, not the
charge. 1 impetus point = $0.000337 = 1 second of reference pod-time
(`src/ledger/rates.ts:9-17`).

Concretely, for the nozzle chosen (`reservationImpetus`, `src/ledger/rates.ts:212`):

- **`sd1-5`** (fitted cost curve, `baseSeconds: 66, perStepSeconds: 1.0`, default 20 steps):
  reservation ≈ ceil(2 × (66 + 20)) ≈ **172 impetus ≈ $0.058** per piece, before settlement
  refunds the unused portion.
- **`flux-schnell`** (no fitted curve yet — it has not accumulated enough completed runs to
  fit one; `src/ledger/rates.ts:148-163`): reservation falls back to the platform-wide
  ceiling, **900 impetus ≈ $0.303** per piece. Settlement is expected well below this given the
  flow's 4-step speed, but there is no per-flow figure until `flux-schnell` earns its own
  `pretium` curve the way `sd1-5` and `krea-turbo` have.

A LoRA stacked on the nozzle adds no separate line item; it is part of the same priced piece
(see the `fixtures/` run below — "Night Grain LoRA · weight 0.8" firing at the session's quoted
~1.00 impetus-per-piece fixture figure). The screen never computes or shows its own price: the
`~` figure comes from `POST /v1/runs/quote` and is relabelled an estimate everywhere it is
rendered, because the server, not the client, is what actually prices and charges
(`launch.ts:22-34`).

## Clause 3 — built and live, a run shown end to end

Built: yes, on `main`, today — `Muse.tsx` (2,375 lines, since the noema-244 split into
sub-components and hooks under `src/platforms/web/app/src/screens/muse/` and
`src/platforms/web/app/src/lib/muse/`) plus its session store
(`src/crystal/MongoMuseSession.ts`, `src/types/museSession.ts`), its routes
(`src/allocutio/api/apiRouter.ts:1720-1875`, mounted under `/v1/data/muse/`), and ~3,750 lines
of supporting `lib/muse` logic, all covered by the hermetic suite
(`tests/unit/crystal/muse*.test.ts`, `tests/unit/web/muse.test.ts`,
`tests/unit/allocutio/api/muse*.test.ts`) — green this session (4,210/4,210, see gate run
below).

Live: yes — the same routes answer 401 (present, auth + credit gated, not 404) on
`noema.art` production (2026-11-20 finding, decisions.log). This seat did not touch production
or staging (no deploy, no ssh — out of scope for an unattended seat), so "live" here is
reasserted from the existing record, not re-verified by this seat against the real site.

Run shown end to end: this seat drove the repo's own hermetic screenshot harness
(`src/platforms/web/app/walk/muse-walk.ts`, built for exactly this purpose —
`muse-is-the-jewel` clause 1) against its local fixture server — no network egress, no
production credentials, nothing that reaches outside the box — and captured a populated,
mid-stream session: a floor of fragments across three categories, a nozzle carrying
"Night Grain LoRA" at weight 0.8, a stream of nine pieces (one still generating), the quoted
per-piece impetus figure on the launch control, the cutting floor sheet, and the sessions
list. Screenshots and the run manifest are attached to this goal's delivered card (not
committed to the repo — `walk/shots/` and `walk/report/` are gitignored, regenerated output by
the harness's own design).

## What this is not

This is not a new flow, a new credit mechanism, or a new "workflow page" concept bolted onto
the crystal — it names, with the crystal's own words, the one that is already built and
already live, because that is what clauses 2 and 3 ask for and it already exists. No new noun
is introduced; `Muse` is the existing product name for an existing `make`-genus iteration loop
over existing `Essentia`/`Signum`/`Actum`/`Collectio` primitives.

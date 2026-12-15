# Metrics — funnel, revenue, reliability, mapped against what is already stored

Every metric below is checked against the crystal's own stores (static code read, `main` as of
this doc — no query was run against a live database to write it; no production number appears
anywhere in this file). Status is one of:

- **RECORDED** — a named collection + field already holds it, with a file:line citation.
- **RECORDED (derived)** — the raw fields exist but nothing today materializes the rollup; it is a
  query away, not a new instrumentation point.
- **NOT RECORDED** — no code path writes it anywhere, durable or otherwise. Where a proxy exists,
  it is named and its gap from the real thing is stated.

The crystal has exactly one generic event log today: **`wide_events`** (`src/analytics/WideEventStore.ts`),
written only on run completion/failure (`src/analytics/analyticsListener.ts` on the `actum.complete`/
`actum.fail` bus events). It already backs two live endpoints:

- `GET /internal/analytics/totals?since=` → `WideEventStore.totals()` — `{revenue, count, failed}`
  (`src/api/internal/analyticsRouter.ts:16-24`, `WideEventStore.ts:40-49`). **Caveat:** the `revenue`
  key there is impetus (credits) spent, not USD — see Revenue §1 below for the real USD book.
- `GET /internal/analytics/recent?...` → `WideEventStore.query()` (`analyticsRouter.ts:27-36`).
- `WideEventStore.sumCostUsd(since)` (`WideEventStore.ts:51-61`) is a real Mongo `$group` COGS
  rollup, written but not yet exposed through a router.

No third-party analytics SDK exists anywhere in the repo (grepped for posthog/mixpanel/amplitude/
segment/gtag — zero hits). Everything below is read off the crystal's own operational stores.

## Funnel

| Metric | Status | Collection.field | Citation |
|---|---|---|---|
| Signup / account created | RECORDED | `animae.natum` | `src/types/anima.ts:112-113`; set once at `AnimaStore.create` |
| First login / first session | RECORDED (proxy, per-platform) | `personae.natum` / `personae.visum` | `src/types/persona.ts:65-68`; stamped by `PersonaStore.findOrCreate` |
| First quote / price shown | NOT RECORDED | — | `GET /v1/payments/packs` is public, unauthenticated, no event logged (`src/allocutio/api/apiRouter.ts:479-480`) |
| First checkout started | NOT RECORDED | — | Stripe webhook only reacts to `checkout.session.completed`/`payment_intent.succeeded`; `checkout.session.created` is never consumed (`src/api/webhooks/stripeWebhook.ts:170`) |
| First payment completed | RECORDED (join needed for per-user USD) | `signa` (`auctor:'stripe:purchase'`) ⋈ `reditus` | see Revenue §1 |
| First generation/run completed | RECORDED | `acta.status='completus'` + `wide_events.event='actum.complete'` | `src/types/actum.ts:43-47,233,241-243`; `src/lib/wide.ts:9-46` |
| Repeat purchase / return within N days | RECORDED (derivable, not materialized) | `signa.{animaId,auctor,natum}` | index at `src/crystal/ensureIndexes.ts:36`; 2nd+ row per anima = repeat |
| Churn signal (last-seen / inactive) | RECORDED (raw, not materialized) | `personae.visum` | `src/types/persona.ts:67-68`; no sweep computes "inactive" today |

Notes:
- **Signup is solid and survives erasure.** GDPR erasure (`Anima.erased`/`erasedAt`, `anima.ts:101-103`)
  tombstones identifying fields but the row (and `natum`) survives, so cohort-by-signup-date stays
  queryable post-erasure.
- **`Actum` carries no identity column by design** (the anonymous half of the crystal — identity
  only reattaches via the 3-hop `nullifier → arcanum signum → deposit signum → anima` chain,
  `actum.ts:15-18`). `wide_events.animaId` is the practical per-user join for "first completed run,"
  but it is optional and absent for anonymous/arcanum-paid runs (`inferByType`, `wide.ts:48-51`) —
  this undercounts anonymous users by design, not by bug.
- **First payment per-user requires a join.** `Reditus` (the USD book) deliberately carries no
  identity field (`reditus.ts:47-50`, "anonymous-in-aggregate" — see ADR-0013 §7). Identity lives on
  `Signum` (`signa`, `auctor:'stripe:purchase'`, `animaId` set — `src/types/significandi.ts:57-127`).
  The two join on the shared Stripe `payment_intent` id (`signa.testis` strips its `stripe:` prefix
  ↔ `reditus.chargeRef`).

## Revenue

| Metric | Status | Collection.field | Citation |
|---|---|---|---|
| Gross revenue / payments received | RECORDED | `reditus.usdFmv` (+ `Redituum.trailingUsdRevenue`) | `src/types/reditus.ts:63-181`; `src/crystal/MongoRedituum.ts:146-174` |
| Refunds / chargebacks | RECORDED | `reditus` reversal rows (`reversalOf`) + `animae.disputeFrozen` | `reditus.ts:112-123,154-165`; `stripeWebhook.ts` `handleRefund`/`handleDispute`; `anima.ts:82-90` |
| Credits spent vs. credits purchased | RECORDED | `signa` ledger + `wide_events.impetus`/`.reservation`/`.refund` | `src/types/significandi.ts`; `src/lib/wide.ts:20-22` |
| ARPU / per-user spend | NOT RECORDED (derivable via join) | `signa` ⋈ `reditus` on `payment_intent` | no existing query performs this join today |
| Payouts to model owners / partners | RECORDED (split across two books — a real inconsistency) | `signa` (`forma:'reward'`) + `mercedes` | see note below |
| Subscription / plan revenue | NOT RECORDED / does not exist | — | only four one-time credit packs exist (`src/ledger/stripePacks.ts:54-59`); no Stripe subscription event type is handled anywhere |

Notes:
- **Gross revenue is the one metric with a ready-made rollup.** `Redituum.trailingUsdRevenue(now)`
  is a real trailing-12-month sum over `reditus.usdFmv`, excluding/netting reversals correctly
  (`MongoRedituum.ts:146-174`). It is fail-closed by construction (ADR-0013 §2): no row is written
  without a priced `usdFmv` and a logged `fmvSource`.
- **Impetus ≠ USD revenue.** `wide_events.impetus` / `WideEventStore.totals().revenue` is credits
  spent (1 impetus point = $0.000337, `actum.ts:20-22`), a usage/cost-basis proxy — not the same
  number as `reditus.usdFmv` (actual inbound cash). The dashboard spec below keeps these as two
  separate tiles on purpose.
- **Payout accounting is split across two books today.** Royalty/host-cut/referral payouts
  (`src/ledger/hooks/{modelRoyalty,hostCut,referralSplit,platformSkim}.ts`, `src/crystal/ownerReward.ts`)
  are impetus-denominated `signa` rows (`forma:'reward'`); only the x402 agent-owner cut flows
  through the USD-denominated, 1099-gated `mercedes` book (`src/crystal/accruePayeePayout.ts`,
  ADR-0013 §4c/§6b). The `mercedes` book's own file header says it is meant to *replace* the
  Signum-reward pattern, but `ownerReward.ts` is still live — the migration is incomplete. **Total
  "payouts owed" cannot be read from one table alone.** This is a reporting gap, not something this
  goal fixes; it is flagged here so a later goal doesn't have to rediscover it.

## Reliability

| Metric | Status | Collection.field | Citation |
|---|---|---|---|
| Run/flow success rate | RECORDED | `acta.status` + `wide_events.status` | `actum.ts:43-47`; `WideEventStore.totals()` |
| Run failure reasons / error codes | RECORDED (structured) | `wide_events.errorCode` (closed taxonomy) + `acta.error` (free text) | `src/lib/classifyError.ts`; `wide.ts:44-46` |
| Run latency / duration | RECORDED, multiple granularities | `acta.{inceptum,completum,duratio,progressus,phaseDurations,executio}` + `wide_events.durationMs`/stage fields | `actum.ts:241-358`; `wide.ts:23-37` |
| Pod/studio provisioning failures | PARTIAL — not on `Materia` itself | only visible as `acta.status='fractus'` + matching `error` text | `src/types/materia.ts:22-26` has no `'failed'` status; a failed provision never creates a Materia row |
| Queue depth / backlog | NOT RECORDED as a time series (derivable live) | `acta.status in ['nascens','agens']` | `src/crystal/MongoActorum.ts:100-112`; no code path persists this as a metric today |
| Retry count per run | NOT RECORDED | — | pod-provision retries loop in-process (`runpodRest.ts`); `acta.externusJobId` is overwritten, not appended, on retry |
| Webhook delivery failures | NOT RECORDED (log-only) | — | `src/api/webhooks/webhookRouter.ts` / `stripeWebhook.ts` log or HTTP-error on failure; no dead-letter collection exists |
| Uptime / health-check history | NOT RECORDED | — | `GET /api/health` is a static liveness ping with no DB read/write; `GET /internal/live` is a live SSE tail only |
| Moderation/safety gate rejections | SPLIT | publish-time: `editiones.status='rejected'` + `.moderation`; generation-time: NOT RECORDED | `src/types/editio.ts:62,84-95,216-221` (`Editionum.listHeld`); `PromptGuard` rejections throw before any `Actum` is created (`CrystalApi.ts:909,927`) — no row anywhere |

Notes:
- **Terminal-state caveat applies across the board.** `acta.status` and `wide_events` both only
  reflect *terminal* outcomes. A `nascens`/`agens` run whose pod dies silently is neither `completus`
  nor `fractus` until the expiry reaper (`Actorum.findExpired()` → `ActumCompletor.fail()`) sweeps it.
  A naive success-rate query taken mid-sweep undercounts failures.
- **Error codes are query-group-able; raw errors require reclassification.** `wide_events.errorCode`
  is a closed taxonomy (`classifyError()`); `acta.error` is reliable but free text.
- **Publish-time moderation is a ready-made admin queue.** `Editionum.listHeld()` already answers
  "what's pending review" — it did not need new instrumentation, just a reader.
- **Generation-time moderation (`PromptGuard`) leaves no trace.** A refused generation never creates
  an `Actum`, so it is invisible to every other metric in this doc too — it is not merely absent from
  reliability reporting, it is absent from the funnel's run-count denominator as well. Flagged, not
  fixed, by this goal.

## The report script

`scripts/report-metrics.ts` computes the subset of the above that is RECORDED and reasonably cheap
to roll up in one pass: signups, the signup → first-paid → first-run funnel, gross USD revenue
(trailing window) + refund rate, credits spent vs. infra cost margin, run success rate + latency
percentiles, and last-seen recency buckets. It is READ-ONLY — every query is a `find`/`aggregate`;
it issues no writes and connects only via `MONGODB_URI`/`DB_NAME` the caller supplies (same
convention as `scripts/report-addressless-intellae.ts`). It was **not run against the production
database to write this doc or the dashboard spec below** — every number in this document and on the
delivered card is illustrative/synthetic, never a real figure read off `noema`'s live cluster. Its
pure computation functions are exercised by a hermetic test (`tests/unit/scripts/report-metrics.test.ts`)
against fixture documents — no database required.

## Dashboard spec — eight tiles

A first cut, ordered funnel → revenue → reliability, each tile naming the exact field(s) behind it
so a later UI task has no ambiguity about what to query:

1. **Signups (daily)** — count of `animae` by `natum` day. *(Funnel)*
2. **Funnel conversion: signup → first paid → first run** — three counts + two conversion
   percentages, from `animae.natum`, earliest `signa{auctor:'stripe:purchase'}.natum` per anima, and
   earliest `wide_events{event:'actum.complete'}.animaId` per anima. *(Funnel)*
3. **Gross USD revenue (trailing 30d + trailing 12mo)** — `Redituum.trailingUsdRevenue`-style sum
   over `reditus.usdFmv`, both windows side by side. *(Revenue)*
4. **Refund / chargeback rate** — reversal-row count over original-row count in `reditus`, plus the
   count of `animae.disputeFrozen=true`. *(Revenue)*
5. **Credits spent vs. infra cost (margin)** — `wide_events.impetus` (converted to USD at
   $0.000337/pt) vs. `wide_events.costUsd`, summed over a window. *(Revenue)*
6. **Run success rate** — `completed / (completed + failed)` over a window, from `wide_events.status`
   (or `acta.status`), with the terminal-state caveat noted on the tile itself. *(Reliability)*
7. **Run latency (p50 / p95)** — percentiles of `wide_events.durationMs` over a window. *(Reliability)*
8. **Active users (1d / 7d / 30d recency)** — three counts of distinct `animaId` by max
   `personae.visum` falling in each window — the churn/retention signal. *(Reliability/Funnel overlap,
   placed here since it reads off the same recency field as the churn metric above.)*

Each tile is a read against collections that already exist; none requires new instrumentation to
ship this first cut. The two gaps this spec deliberately leaves for a later goal: pricing-shown /
checkout-started events (nothing upstream of a completed run is logged today) and a unified payout-
owed view (split across `signa` and `mercedes`, noted above).

# CSAM detection — self-serve instructions

**Who this is for:** whoever at the company is doing these sign-ups directly, without a paid
vendor or outside counsel. **What this document does:** names which free services to sign up
for and which registration to start. **What it does not do:** it does not sign up for
anything, does not submit any application, does not register anything, does not pay anyone,
and does not retain outside counsel or an outside firm. Every account, click, and form
submission below is the operator's own to do.

No paid vendor is contracted and no outside firm is retained for this; what's left is free
self-registration, done directly by the company. See `docs/legal/csam-detection-vendors.md`
for the full vendor comparison and reasoning — this document only extracts the free, self-serve
steps from it.

## The two free baselines

These are known-image/video **hash-matching** services (they catch re-uploads of material
already in a shared database; they do not catch brand-new generated content — that gap is
tracked separately and is out of scope here). Both are free for a qualifying service.

1. **Microsoft PhotoDNA.** Go to Microsoft's PhotoDNA program page (search "Microsoft
   PhotoDNA" if the address below has moved — microsoft.com/photodna) and use their
   application/contact form to request access for this platform. It's free; approval is
   Microsoft reviewing who's asking, not a purchase. You'll get back API credentials and a hash
   set/matching service once approved.
2. **Google CSAI Match / Content Safety API.** Go to Google's child-safety program pages
   (search "Google protecting children" / protectingchildren.google) and apply the same way —
   a request for access, not a purchase. This is the free hash-matching counterpart for video.

Do both; they're complementary (PhotoDNA leans image, CSAI leans video), and both are a form
to fill out, not a contract to sign.

## The registration: NCMEC ESP

Separately from the two services above, register this platform as an **Electronic Service
Provider (ESP)** with the National Center for Missing & Exploited Children (NCMEC). This is
what lets us file CyberTipline reports when a human reviewer confirms something is CSAM — it's
a legal reporting duty (18 U.S.C. §2258A), not optional, and the registration itself is free.

- Go to NCMEC's site (missingkids.org) and look for the ESP / CyberTipline reporting program —
  the registration is aimed at platforms like ours that host user uploads.
- You'll be asked who the reporting contact is (you) and basic facts about the platform.
- This is a registration, not a hire — no firm, no accountant, no lawyer is engaged by doing
  this.

## Where this plugs into the code

Nothing below needs touching to do the sign-ups above — it's here so you know what the
accounts eventually feed:

- `src/crystal/ModerationGate.ts` — the publish-boundary gate. Today it fails closed
  (`denyModerationGate`): with no scanner wired in, public (feed/marketplace) publishing is
  refused outright, which is the safe state. Once PhotoDNA/CSAI access exists, the hash sets
  point at it via `CSAM_HASHSET_PATH`.
  `MODERATION_MANUAL_REVIEW=1` is the interim human-review posture (hold everything for a
  person instead of staying fully closed) if you ever want the feed open before a classifier
  is wired in — your call, not something this document decides for you.
- `src/crystal/PromptGuard.ts` — the generation-time input filter. Runs today on built-in
  rules; `CSAM_PROMPT_LEXICON_PATH` can point it at a sharper lexicon later.
- `src/crystal/CsamReviewReporter.ts` — the port a human reviewer's confirmed-CSAM action
  files an NCMEC report through, once ESP registration above is live.

## When you're done signing up

Nothing in this repo needs to change just because you registered — these are external
accounts. If you want the hash sets or credentials actually wired into the running gate, that's
a follow-up seat: hand the credentials across (never commit them to the repo) and point
`CSAM_HASHSET_PATH` / the private compliance module at them.

# Failure modes

Every failure class `scripts/report-failures.ts` can ever print, each marked `fixed` (the PR
that closed it — the class should no longer occur) or `answered` (what the user is told, and
whether trying again can help). `--against docs/ops/failure-modes.md` fails the report the
moment a class it prints has no entry here, so this file is the catalog's whole job: it is read
by machine, not just by a person skimming it.

**The class name is a `retryVerdict.ts` `FAILURE_MODES` row's `nomen` — exactly, letter for
letter — plus the two names `failureClass()` returns itself: `ipless-host` (the typed marker,
same name as its own table row) and `unclassified` (no row recognised the text). Add a class
here the same day a row is added there; the table is the one place a new failure mode is named,
this is the one place its answer lives.**

The heading format a new entry MUST use:

```
## <class-nomen> — fixed (#<PR>)
```
or
```
## <class-nomen> — answered
```

## insufficient-funds — answered

The payer's balance can't cover the run. Told directly: "You don't have enough credits. Use
/status to check your balance." Retrying the identical request fails the identical way until
the balance changes — this is never retried automatically, and a human retry only helps after
a top-up.

## content-refused — answered

The prompt was refused by the safety guard before any pod was spent. Retrying the identical
request is refused the identical way; the answer is to change the request, not to resend it.

## config-error — answered

The flow itself (a `modus` id, an `aditus` field) is wrong or missing — not the run, the setup.
Told "This workflow isn't set up correctly. Please contact support." A retry cannot fix a flow
that was never going to run; this is the operator's to fix, not the payer's to retry past.

## forbidden — answered

The caller isn't authorised for the model or flow — a permission state, not a transient one.
Retrying changes nothing until the permission does.

## execution-error — answered

The job reached the pod and failed on its own terms (a CUDA/cuDNN error, an out-of-memory kill).
Told "Generation failed on the pod — try again." — offered as a retry because the SAME inputs on
a DIFFERENT pod can succeed (available VRAM varies pod to pod), but it is not auto-retried on the
payer's credits: an OOM is information about the request's own size, and a platform-funded retry
of the same request is not guaranteed to differ.

## lora-missing — answered

ComfyUI's loader still can't see a LoRA the run named, even after the one race-retry
`comfyrunner.py` already gives a just-downloaded model. Told "The model '<name>' this run needs
couldn't be found. Please contact support." — no "try again" offered, because the identical
retry reads the identical registry entry and fails the identical way.

The dominant cause of this class — LoRA downloads double-nesting under `models/models/...` so
ComfyUI's own scanner never found 247 of 300 live LoRA records — was root-caused and fixed
(#806); the user-facing copy for whatever still reaches this class was fixed separately (#807).
The class itself stays open: any future download or registry mismatch still lands here, and
still has no retry that helps.

## ipless-host — answered

A pod reached RUNNING but never published a public IP; the platform itself abandons it and
tries a fresh pod — invisible to the payer, who sees nothing from this class directly. Classified
`infra-retry`: the job never ran, so a different machine is a materially different attempt, and
the platform exhausts its own retries before any terminal message reaches the payer.

## ssh-not-ready — answered

The pod booted but `sshd` never answered inside the readiness window. Told "Pod started but SSH
was unreachable — try again." `infra-retry`: nothing about the request is implicated, so a fresh
pod is a real second chance, and the platform retries automatically before this reaches the
payer as terminal.

## provision-failed — answered

The provider had no capacity for the requested GPU class. Told "Couldn't start a GPU pod —
RunPod may be at capacity. Try again in a minute." `infra-retry` — capacity is time-varying, so
trying again later is a genuinely different attempt, not a resend of the same failure.

## silent-pod — answered

The pod was locked (ours and reachable) and then never posted a first status within the
first-heartbeat deadline — the runtime itself never spoke. Told the bootstrap-timeout copy,
"Runtime startup timed out — try again." `infra-retry`: a fresh pod's runtime coming up cleanly
is a real second chance; the platform retries automatically before this is terminal.

## actum-expired — answered

The run's outer deadline elapsed with no webhook ever arriving — the one class with no stage,
because an elapsed outer deadline says WHEN, never WHERE the run actually died. `infra-retry`
and release-only: the full reservation returns to the payer, and the platform's expiry reaper
is what reaches this class, not a request the payer made again.

## throttled — answered

Every candidate pod was download-throttled below the usable floor while fetching weights. Told
"Couldn't get a fast enough GPU — the provider was throttling downloads on every pod we tried.
Try again shortly." `infra-retry`: throttling is a provider-side, time-varying condition, so a
later attempt is a real second chance.

## runtime-startup — answered

The runtime process (ComfyUI) never came up on an otherwise healthy pod. Told the same
bootstrap-timeout copy as `silent-pod`. `infra-retry` for the identical reason: the runtime
failing to start is about that pod, not about the request.

## model-download-failed — answered

The pod ran out of disk (or otherwise could not complete) fetching weights — e.g. `wget`
returning a non-zero exit status against a full disk. Told "Couldn't get the model weights onto
the pod — try again." Classified `quit` (not auto-retried on the payer's credits) rather than
`infra-retry`: whether a transient disk-pressure condition on one pod deserves an automatic
second attempt is a retry-policy decision this table deliberately leaves open (noema-391), not
answered by naming the mode. A payer-initiated retry CAN help if the condition was transient to
that one pod; it is simply not spent automatically on their behalf today.

## ssh-exhausted — answered

Every provisioning attempt for a training launch was abandoned without ever reaching an
SSH-reachable host. Classified `quit` for the same reason as `model-download-failed`: this is
the unmatched default this mode already had before it was named, preserved on purpose rather
than silently turned into an automatic retry.

## bootstrap-budget — answered

The provisioning budget ran out mid-bootstrap, before the launch command ever ran. Same posture
as the two rows above: named so it is visible in a report, `quit` so naming it changes no
existing retry behaviour.

## unclassified — answered

No row in `retryVerdict.ts`'s `FAILURE_MODES` table recognises the recorded text yet. Told the
fully generic "Something went wrong. Please try again." — offered as a retry because nothing
specific is known to be WRONG with the request; it is also the signal that the table is missing
a row, which is this file's and that table's cue to grow one (see noema-390's own history: three
real production failures sat here, unrecognised, until they were each given a row).

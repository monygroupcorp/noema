// =============================================================================
// classifyError — low-level infra error text → the one sentence a caller sees
// =============================================================================
//
// Used in TelegramAllocutio, ExecuteFlow and the `/v1` run projection, so one failure
// says one thing everywhere and no raw exception text is ever the user-facing copy.
//
// TWO RULES THIS FILE NOW KEEPS (noema-390):
//
//  1. The generic sentence is a LAST resort, not the answer for anything the platform
//     already identified. Three of the four MiniMax H3 bring-up failures — a full disk
//     during the weight download, a launch that never reached a reachable host, and a
//     runner that never came up — reached the caller as "Something went wrong" while the
//     server log named the cause. Before falling through, this asks the failure-mode
//     table WHERE the run died and says at least that much.
//
//  2. It does not assert accounting outcomes it cannot see. Several sentences used to end
//     "Your credits weren't charged". This function is handed one string and has no view
//     of the ledger: on the bring-up runs that happened to be true because the reservation
//     released, but it was asserted, never verified. A caller's balance is authoritative
//     and reachable (/status, GET /v1/me/balance); a confident wrong sentence is not.
// =============================================================================

import { failureStage, type FailureStage } from './retryVerdict.js'

/**
 * The sentences, named once. A matched branch below and the stage fallback return the
 * SAME string for the same condition, so the two paths cannot drift into two different
 * ways of describing one failure.
 */
const PROVISION_COPY = "Couldn't start a GPU pod — RunPod may be at capacity. Try again in a minute."
const SSH_COPY       = 'Pod started but SSH was unreachable — try again.'
const BOOTSTRAP_COPY = 'Runtime startup timed out — try again.'
const DOWNLOAD_COPY  = "Couldn't get the model weights onto the pod — try again."
const EXECUTE_COPY   = 'Generation failed on the pod — try again.'
const TRAINING_COPY  = 'Training failed and will not succeed by retrying as-is. Check /status for your balance, or contact support if you want to try the same settings again.'
const GENERIC_COPY   = 'Something went wrong. Please try again.'

/**
 * What each stage says when no branch above matched but the table still knows where the
 * run died. Total over `FailureStage`, so a new stage cannot be added without copy.
 */
const STAGE_COPY: Record<FailureStage, string> = {
  provision: PROVISION_COPY,
  ssh:       SSH_COPY,
  bootstrap: BOOTSTRAP_COPY,
  download:  DOWNLOAD_COPY,
  execute:   EXECUTE_COPY,
}

/** The pattern classifyError itself matches to name a training run that ran and failed on
 *  its own terms (e.g. a cuDNN init error at step 0) — exported so a caller can tell this
 *  one failure mode apart from the rest without re-deriving the regex. */
const TRAINING_FAILURE_PATTERN = /training (error|failed) at step/i

/** True when this failure is the terminal training case TRAINING_COPY describes: the
 *  identical retry fails the same way, so a caller must not offer to retry it. */
export function isTerminalTrainingFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return TRAINING_FAILURE_PATTERN.test(msg)
}

/** comfyrunner.py raises this verbatim (see its `_LORA_MISSING_RE`) once a lora is still
 *  missing from ComfyUI's own listing after the one race-retry it already gives a
 *  just-downloaded model. Whatever is wrong with the registry entry at that point is wrong
 *  on the next attempt too, so this is named ahead of EXECUTE_COPY's "try again". */
const LORA_MISSING_PATTERN = /Unable to find lora with name '([^']*)'/

/** True for the terminal lora-missing case LORA_MISSING_PATTERN names: identical retry
 *  fails the same way, so a caller must not offer to retry it. */
export function isTerminalLoraMissingFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return LORA_MISSING_PATTERN.test(msg)
}

/** Maps low-level infra error messages to user-facing copy. */
export function classifyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)

  if (/insufficient funds/i.test(msg))
    return "You don't have enough credits. Use /status to check your balance."

  // A weight the USER added to the run — a LoRA their prompt triggered, a model they pinned —
  // whose registry record names no file. The Compiler refuses before any pod exists and names
  // the model as the user knows it; the way forward is theirs (drop the word, unpin it), so the
  // sentence says that rather than sending them to support for their own loadout.
  const unfetchable = /'([^']+)' has no downloadable file yet/.exec(msg)
  if (unfetchable || /MODEL_UNFETCHABLE/.test(msg)) {
    const name = unfetchable ? `'${unfetchable[1]}' ` : ''
    return `The model ${name}has no downloadable file yet, so it can't be used in a run. Leave out its trigger word, or take it out of your loadout, and try again.`
  }

  // A flow whose modus is missing, or whose weights were never registered with a download
  // address, fails before any pod exists and fails the same way next time. "Try again" would
  // be a lie; this is the operator's to fix.
  if (/modus.*not found/i.test(msg) || /No URL for model/i.test(msg) || /MODEL_NOT_RESOLVED/.test(msg))
    return "This workflow isn't set up correctly. Please contact support."

  const loraMissing = LORA_MISSING_PATTERN.exec(msg)
  if (loraMissing) {
    const name = loraMissing[1] ? `'${loraMissing[1]}' ` : ''
    return `The model ${name}this run needs couldn't be found. Please contact support.`
  }

  if (
    /RunPod pod provision failed/i.test(msg) ||
    /no capacity/i.test(msg) ||
    /provision.*failed/i.test(msg)
  )
    return PROVISION_COPY

  if (/SSH not ready/i.test(msg) || /sshd did not become ready/i.test(msg))
    return SSH_COPY

  if (
    /comfyrunner did not become ready/i.test(msg) ||
    /comfyrunner not reachable/i.test(msg)
  )
    return BOOTSTRAP_COPY

  // A training run that died inside the job itself (aitktrainer.py's RuntimeError, e.g. a
  // cuDNN init failure at step 0) ran and failed on its own terms — the identical retry
  // fails the same way (R2, 2026-11-16). Named ahead of EXECUTE_COPY, whose "Generation
  // failed … try again" is both the wrong noun for a training run and a false invitation:
  // this is terminal, not a transient pod fluke.
  if (TRAINING_FAILURE_PATTERN.test(msg))
    return TRAINING_COPY

  if (/comfyrunner.*job failed/i.test(msg) || /execution.*failed/i.test(msg))
    return EXECUTE_COPY

  if (/throttl/i.test(msg))
    return "Couldn't get a fast enough GPU — the provider was throttling downloads on every pod we tried. Try again shortly."

  if (/timeout|timed out|expired/i.test(msg))
    return 'The job timed out. The pod is being shut down — try again.'

  // The last thing before giving up: the failure-mode table recognises modes none of the
  // branches above name (a full disk, an exhausted launch, a bootstrap budget), and its
  // stage is enough to say something true and specific. Only a failure the platform genuinely
  // did not identify reaches the generic sentence now.
  const stage = failureStage(msg)
  if (stage) return STAGE_COPY[stage]

  return GENERIC_COPY
}

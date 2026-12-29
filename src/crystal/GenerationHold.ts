// =============================================================================
// GenerationHold — refuse a run of a flow or model held off public serving,
// independent of catalog listing (`Modus.disabled` / `Intella.disabled`)
// =============================================================================
//
// `disabled` already pulls a flow out of `listFlows` and a model out of `listModels`/
// `readPublicCatalog` (the public-catalog listing filters). Listing is not enforcement: a caller
// who already knows a held id can still name it directly, bake it into a saved flow's `intellae`,
// or reach it through a composite step. This is the run-time half — refused above the `Inceptio`
// literal, same boundary and "costs nothing" guarantee as `_assertUseTerms`/`_assertTerritory`
// (core.ts) — and it walks the SAME lineage `requiredUseTerms` (useTerms.ts) does: a modus's own
// flag, its weight manifest, its composite steps, and its saved-from parent, so a held flow or
// weight cannot be reached through composition or forking either.
//
// TRAINING is a SEPARATE reach that the Modus/Intella walk above does not cover: the training
// modus (`modus.aitoolkit-training`) is itself ordinary and carries no held weight — what is held
// is the ARBITRARY base model a caller names in `aditus.baseModel`, free text resolved against
// `aitkConfig.ts`'s preset registry at run time, never a `Modus.intellae` entry the walk above can
// see. A held base means a NEW LoRA trained on it counts exactly as one already seeded does —
// `heldTrainingBase` below is the held-ness check for that path.
// =============================================================================

import type { Modus } from '../types/modus.js'
import { resolveBasePreset, AITK_BASE_PRESETS, type AitkBasePreset } from './aitkConfig.js'

/** How many linked flows (steps and saved-from parents) are walked. Mirrors `useTerms.ts`'s
 *  `MAX_LINKS` — a real lineage is a handful of links; this only bounds a pathological one. */
const MAX_LINKS = 64

/** The shape `heldVerdict` walks: a hold flag, a weight manifest, a composite's steps, and a
 *  saved flow's parent. */
export type HoldBearing = Pick<Modus, 'disabled' | 'gradus' | 'intellae' | 'fonte'>

/** Why a caller may not run this flow at all, or that they may. */
export type HoldVerdict =
  | { ok: true }
  | { ok: false; reason: 'flow'; modusId: string }
  | { ok: false; reason: 'model'; intellaId: string }
  | { ok: false; reason: 'unresolved' }

/**
 * May this caller run this flow, independent of licence-terms acceptance or territory? Checks
 * the modus's own `disabled` flag, then walks its weight manifest and its composite/fork lineage
 * for a held weight or a held flow reached indirectly — a composite that wraps a held flow, or a
 * saved flow that bakes in a held weight, is held exactly as running it directly would be.
 *
 * `modusId` names the TOP-level flow for the `reason:'flow'` case when `modus` itself is held;
 * a held flow reached through the lineage names itself instead.
 */
export async function heldVerdict(
  modus: HoldBearing | null | undefined,
  modusId: string | undefined,
  find: (id: string) => Promise<HoldBearing | null>,
  findIntellaDisabled: (id: string) => Promise<boolean>,
): Promise<HoldVerdict> {
  if (!modus) return { ok: true }
  if (modus.disabled) return { ok: false, reason: 'flow', modusId: modusId ?? '?' }

  const seen = new Set<string>()
  const queue: Array<HoldBearing | null | undefined> = [modus]
  while (queue.length > 0) {
    const m = queue.shift()
    if (!m) continue
    for (const weight of m.intellae ?? []) {
      if (await findIntellaDisabled(weight.id)) return { ok: false, reason: 'model', intellaId: weight.id }
    }
    for (const next of [...(m.fonte ? [m.fonte] : []), ...(m.gradus ?? []).map((g) => g.modusId)]) {
      if (seen.has(next)) continue
      // A lineage too long to finish reading is never taken to be clear (mirrors `useTerms.ts`'s
      // `UNRESOLVED_LINEAGE` — fails CLOSED, the opposite of a missing-terms "nothing declared").
      if (seen.size >= MAX_LINKS) return { ok: false, reason: 'unresolved' }
      seen.add(next)
      const child = await find(next)
      if (child?.disabled) return { ok: false, reason: 'flow', modusId: next }
      queue.push(child)
    }
  }
  return { ok: true }
}

/**
 * Ai-toolkit base-model PRESET KEYS (`aitkConfig.ts`'s `AITK_BASE_PRESETS`) held off training —
 * the base itself, not any one LoRA trained on it, by reference to the preset object rather than
 * a name string so every alias (`qwen-image-2`, `qwen2.1`, …) that `resolveBasePreset` collapses
 * onto it is held too.
 */
const HELD_TRAINING_BASES: ReadonlySet<AitkBasePreset> = new Set(
  ['qwen-image-2.1'].map((key) => AITK_BASE_PRESETS[key]),
)

/**
 * May a NEW LoRA be trained on `baseModel` (a training run's `aditus.baseModel`, any preset key
 * or alias)? Independent of `heldVerdict` above — the training modus itself carries no held
 * weight; what is held is whichever base the caller names at request time, so this resolves the
 * alias to its preset and checks THAT, not a string. An unresolvable `baseModel` is not this
 * function's concern (the training admission check that calls `resolveBasePreset` separately
 * already refuses it as a malformed input) — it reads false here, same as any other unheld base.
 */
export function heldTrainingBase(baseModel: string): boolean {
  let preset: AitkBasePreset
  try {
    preset = resolveBasePreset(baseModel)
  } catch {
    return false
  }
  return HELD_TRAINING_BASES.has(preset)
}

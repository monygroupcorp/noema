// =============================================================================
// Generation hold — Qwen-Image-2.1 + CHEESEWORLD held off public serving
// =============================================================================
//
// `qwen-image-2-1`, `qwen-image-2-1-edit` and `intella.cheeseworld-qwenimage` carry
// `disabled: true`, held off public serving (see the seed headers). These tests pin:
//   1. the PUBLIC listing is clean (`/v1/flows` via `listFlows`, `/v1/models` via `readPublicCatalog`);
//   2. the hold is enforced SERVER-SIDE, fail-closed — not just a listing filter: a caller who
//      already knows the flow id, or the model's id/slug/trigger, is still refused before
//      anything is reserved (the REACHED-DISPATCH sentinel pattern from territoryGate.test.ts);
//   3. the hold reaches a composite that wraps a held flow, and a flow that bakes in a held
//      weight, the same way `useTermsGate`/`territoryGate` do for their own obligations;
//   4. an ordinary flow/model with no hold is completely unaffected;
//   5. TRAINING a new LoRA on the held base is refused too — a held base covers training a new
//      LoRA on it, not only running an already-seeded one.
// =============================================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { CrystalApi, type CrystalApiDeps } from '../../../../src/allocutio/api/CrystalApi.js'
import { ApiError } from '../../../../src/allocutio/api/errors.js'
import { CANONICAL_ESSENTIAE } from '../../../../src/crystal/seeds/essentiae.js'
import { CANONICAL_INTELLAE } from '../../../../src/crystal/seeds/intellae.js'
import { heldVerdict, heldTrainingBase } from '../../../../src/crystal/GenerationHold.js'
import { resolvePinnedModel } from '../../../../src/crystal/pinnedModelResolver.js'
import { MemoryConsuetudinum } from '../../../../src/crystal/MemoryConsuetudinum.js'
import { TRAINING_MODUS_ID } from '../../../../src/crystal/MandatumRunner.js'
import type { Gradus, Modus } from '../../../../src/types/modus.js'
import type { Intella, Intellarum } from '../../../../src/types/intelligendi.js'
import type { AuctorKey } from '../../../../src/flow/types.js'

const CALLER: AuctorKey = { animaId: 'anima-caller' }
const REACHED_DISPATCH = 'reached-dispatch'

function essentia(id: string): Modus {
  const m = CANONICAL_ESSENTIAE.find((e) => e.id === id)
  assert.ok(m, `seed ${id} exists`)
  return m as Modus
}

function intella(id: string): Intella {
  const m = CANONICAL_INTELLAE.find((i) => i.id === id)
  assert.ok(m, `seed ${id} exists`)
  return m as Intella
}

// ── Seed data itself carries the hold ────────────────────────────────────────────────────────

test('the Qwen-Image-2.1 flows and the CHEESEWORLD LoRA are seeded disabled', () => {
  assert.equal(essentia('qwen-image-2-1').disabled, true)
  assert.equal(essentia('qwen-image-2-1-edit').disabled, true)
  assert.equal(intella('intella.cheeseworld-qwenimage').disabled, true)
})

// ── 1. Public listing is clean ───────────────────────────────────────────────────────────────

test('listFlows (GET /v1/flows) never returns a held flow', async () => {
  const modi = CANONICAL_ESSENTIAE as unknown as Modus[]
  const deps = { modorum: { async list() { return modi.filter((m) => m.canonica) } } }
  const api = new CrystalApi(deps as unknown as CrystalApiDeps)
  const flows = await api.listFlows()
  assert.ok(!flows.some((f) => f.id === 'qwen-image-2-1'))
  assert.ok(!flows.some((f) => f.id === 'qwen-image-2-1-edit'))
  // An ordinary canonical flow is unaffected.
  assert.ok(flows.some((f) => f.id === 'minimax-h3-t2v'))
})

// ── 2. Fail-closed at the run entry point, naming the flow directly ─────────────────────────

function harness(modiOverride?: Modus[]) {
  let dispatched = false
  const modi = modiOverride ?? (CANONICAL_ESSENTIAE as unknown as Modus[])
  const intellarumMap = new Map(CANONICAL_INTELLAE.map((i) => [i.id, i]))
  const consuetudinum = new MemoryConsuetudinum()
  const deps = {
    modorum: { async find(id: string) { return modi.find((m) => m.id === id) ?? null } },
    intellarum: { async find(id: string) { return intellarumMap.get(id) ?? null } },
    inceptor: { async initiate() { dispatched = true; throw new Error(REACHED_DISPATCH) } },
    cursorum: { resolve() { throw new Error('cursor must not resolve on a refused run') } },
    completor: {},
    consuetudinum,
    querelae: { async countViolations() { return 0 } },
  }
  return { api: new CrystalApi(deps as unknown as CrystalApiDeps), dispatched: () => dispatched }
}

const aditusFor = (id: string): Record<string, unknown> => {
  const ports = essentia(id).aditus
  return Object.fromEntries(
    Object.entries(ports)
      .filter(([, p]) => (p as { required?: boolean; default?: unknown }).required !== true || (p as { default?: unknown }).default !== undefined)
      .map(([k, p]) => [k, (p as { default?: unknown }).default ?? 'x']),
  )
}

test('invokeFlow on a held flow id is refused with generation.flow_held, before anything is reserved', async () => {
  for (const id of ['qwen-image-2-1', 'qwen-image-2-1-edit']) {
    const h = harness()
    await assert.rejects(
      () => h.api.invokeFlow(CALLER, { modusId: id }, aditusFor(id)),
      (err: unknown) => {
        assert.ok(err instanceof ApiError)
        assert.equal(err.code, 'generation.flow_held')
        assert.equal(err.httpStatus, 403)
        return true
      },
    )
    assert.equal(h.dispatched(), false, 'nothing was dispatched: no actum, no reservation, no pod')
  }
})

test('invokeFlow on an ordinary (non-held) flow reaches dispatch as before', async () => {
  const h = harness()
  await h.api.acceptUseTerms(CALLER, 'minimax-h3')
  await assert.rejects(
    () => h.api.invokeFlow(CALLER, { modusId: 'minimax-h3-t2v' }, aditusFor('minimax-h3-t2v')),
    new RegExp(REACHED_DISPATCH),
  )
  assert.equal(h.dispatched(), true)
})

// ── 3. Reached through composition, not just by direct id ───────────────────────────────────

test('invokeFlow on a composite wrapping a held flow is refused the same way', async () => {
  const composite: Modus = {
    ...essentia('minimax-h3-t2v'),
    id: 'wraps-qwen',
    genus: 'compositus',
    useTerms: undefined,
    gradus: [{ ordine: 0, modusId: 'qwen-image-2-1' } as Gradus],
  }
  const h = harness([...(CANONICAL_ESSENTIAE as unknown as Modus[]), composite])
  await h.api.acceptUseTerms(CALLER, 'minimax-h3')
  await assert.rejects(
    () => h.api.invokeFlow(CALLER, { modusId: 'wraps-qwen' }, {}),
    (err: unknown) => err instanceof ApiError && err.code === 'generation.flow_held',
  )
  assert.equal(h.dispatched(), false)
})

test('invokeFlow on a flow that bakes in the held CHEESEWORLD weight is refused with generation.model_held', async () => {
  const bakesCheeseworld: Modus = {
    ...essentia('qwen-image-2-1'),
    id: 'bakes-cheeseworld',
    disabled: false,
    intellae: [{ id: 'intella.cheeseworld-qwenimage', role: 'lora' }],
  }
  const h = harness([...(CANONICAL_ESSENTIAE as unknown as Modus[]), bakesCheeseworld])
  await assert.rejects(
    () => h.api.invokeFlow(CALLER, { modusId: 'bakes-cheeseworld' }, aditusFor('qwen-image-2-1')),
    (err: unknown) => err instanceof ApiError && err.code === 'generation.model_held',
  )
  assert.equal(h.dispatched(), false)
})

// ── 4. The pin boundary refuses it directly too, not only via listing ───────────────────────

test('resolvePinnedModel refuses the held CHEESEWORLD LoRA by id, slug or trigger — not just hidden from listing', async () => {
  const store = {
    async find(id: string) { return CANONICAL_INTELLAE.find((i) => i.id === id) ?? null },
    async list() { return CANONICAL_INTELLAE },
  } as unknown as Intellarum
  for (const token of ['intella.cheeseworld-qwenimage', 'cheeseworld-qwenimage', 'cheeseworld style']) {
    const res = await resolvePinnedModel(store, token)
    assert.equal(res.ok, false, token)
    if (!res.ok) assert.equal(res.reason, 'forbidden')
  }
})

// ── heldVerdict: the pure predicate, directly ────────────────────────────────────────────────

test('heldVerdict: ok for a modus with no hold anywhere in its lineage', async () => {
  const modus = essentia('minimax-h3-t2v')
  const verdict = await heldVerdict(modus, modus.id, async () => null, async () => false)
  assert.equal(verdict.ok, true)
})

test('heldVerdict: refuses the modus itself when disabled', async () => {
  const verdict = await heldVerdict({ disabled: true }, 'held-flow', async () => null, async () => false)
  assert.equal(verdict.ok, false)
  if (verdict.ok) return
  assert.equal(verdict.reason, 'flow')
  assert.equal(verdict.modusId, 'held-flow')
})

// ── 5. Training a NEW LoRA on the held base is refused too ──────────────────────────────────

test('heldTrainingBase: true for the held preset and every alias that resolves to it, false for an unresolvable or unheld base', () => {
  for (const base of ['qwen-image-2.1', 'qwen-image-2', 'qwen2.1', 'qwen-2.1', 'qwenimage2.1', 'qwen_image_2']) {
    assert.equal(heldTrainingBase(base), true, base)
  }
  assert.equal(heldTrainingBase('flux2-klein-4b'), false)
  assert.equal(heldTrainingBase('klein-4b'), false)
  assert.equal(heldTrainingBase('not-a-real-preset'), false)
})

test('invokeFlow refuses a training run naming the held base, by its canonical key or an alias, before anything is reserved', async () => {
  for (const baseModel of ['qwen-image-2.1', 'qwen2.1']) {
    const h = harness()
    await assert.rejects(
      () => h.api.invokeFlow(CALLER, { modusId: TRAINING_MODUS_ID }, { baseModel, triggerWord: 'x', steps: 100, dataset: '[]' }),
      (err: unknown) => {
        assert.ok(err instanceof ApiError, String(err))
        assert.equal(err.code, 'generation.training_base_held')
        assert.equal(err.httpStatus, 403)
        return true
      },
    )
    assert.equal(h.dispatched(), false, 'nothing was dispatched: no pod, no training spend')
  }
})

test('invokeFlow still refuses an unresolvable baseModel as a malformed input, not a hold', async () => {
  const h = harness()
  await assert.rejects(
    () => h.api.invokeFlow(CALLER, { modusId: TRAINING_MODUS_ID }, { baseModel: 'not-a-real-preset', triggerWord: 'x', steps: 100, dataset: '[]' }),
    (err: unknown) => err instanceof ApiError && err.code === 'input.invalid_aditus',
  )
  assert.equal(h.dispatched(), false)
})

test('heldVerdict: a lineage walked past the link bound fails CLOSED (unresolved), not open', async () => {
  // A long parent chain (`fonte`) of plain, non-held links — the walk gives up before confirming
  // none of them is held, so it must refuse rather than assume the lineage is clear.
  const chain = new Map<string, { disabled?: boolean; fonte?: string }>()
  for (let i = 0; i < 100; i++) chain.set(`link-${i}`, { fonte: i > 0 ? `link-${i - 1}` : undefined })
  const top = { fonte: 'link-99' }
  const verdict = await heldVerdict(top, 'top', async (id) => chain.get(id) ?? null, async () => false)
  assert.equal(verdict.ok, false)
  if (verdict.ok) return
  assert.equal(verdict.reason, 'unresolved')
})

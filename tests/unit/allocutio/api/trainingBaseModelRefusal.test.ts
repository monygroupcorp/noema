// =============================================================================
// An unrecognized LoRA-training `baseModel` is refused at the run-submit boundary
// =============================================================================
//
// `modus.aitoolkit-training`'s `baseModel` names an ai-toolkit preset key (or alias) from
// `AITK_BASE_PRESETS` (`src/crystal/aitkConfig.ts`) — a fixed, in-house registry, unlike a
// pinned upstream model id. `resolveBasePreset` throws a plain Error for a key it does not
// know, and that used to surface deep inside the cursor (after a pod may already be
// provisioning) as an unhandled `internal.error` 500 — found live on production: baseModel
// 'qwen-image-2.1' was unrecognized at the time (it has since shipped as a real preset, so
// this suite now exercises the refusal against a baseModel that stays fictional on purpose).
//
// `invokeFlow` now refuses it HERE, above the `Inceptio` literal, same boundary and
// "costs nothing" reasoning as the numeric-constraint check (`portaConstraintRefusal.test.ts`).
// REACHED-DISPATCH SENTINEL harness shared with that suite.
// =============================================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { CrystalApi, type CrystalApiDeps } from '../../../../src/allocutio/api/CrystalApi.js'
import { ApiError } from '../../../../src/allocutio/api/errors.js'
import { MODUS_AITOOLKIT_TRAINING } from '../../../../src/crystal/seeds/modi.js'
import type { Inceptio } from '../../../../src/types/cursus.js'
import type { AuctorKey } from '../../../../src/flow/types.js'

const CALLER: AuctorKey = { animaId: 'anima-caller' }
const REACHED_DISPATCH = 'reached-dispatch'

const BASE_ADITUS = {
  dataset: '[{"url":"https://example.test/a.png"}]',
  triggerWord: 'trigword',
  steps: 1200,
}

function harness() {
  let seen: Inceptio | undefined
  const deps = {
    modorum: { async find(id: string) { return id === MODUS_AITOOLKIT_TRAINING.id ? MODUS_AITOOLKIT_TRAINING : null } },
    inceptor: {
      async initiate(inceptio: Inceptio) {
        seen = inceptio
        throw new Error(REACHED_DISPATCH)
      },
    },
    cursorum: { resolve() { throw new Error('cursor must not resolve on a refused run') } },
    completor: {},
    consuetudinum: {
      async resolveAffines() { return undefined },
      async resolveGeneratio() { return undefined },
    },
  }
  return { api: new CrystalApi(deps as unknown as CrystalApiDeps), dispatched: () => seen }
}

test('an unrecognized baseModel is refused as input.invalid_aditus, not an unhandled 500', async () => {
  const h = harness()
  await assert.rejects(
    () => h.api.invokeFlow(CALLER, { modusId: MODUS_AITOOLKIT_TRAINING.id }, { ...BASE_ADITUS, baseModel: 'definitely-unknown-base-xyz' }),
    (err: unknown) => {
      assert.ok(err instanceof ApiError, 'refused as a request error, not a 500')
      assert.equal(err.code, 'input.invalid_aditus')
      assert.equal(err.httpStatus, 422)
      assert.equal((err.toBody().details as { porta?: string })?.porta, 'baseModel')
      assert.equal((err.toBody().details as { value?: string })?.value, 'definitely-unknown-base-xyz')
      return true
    },
  )
  assert.equal(h.dispatched(), undefined, 'nothing was dispatched: no actum, no reservation, no pod')
})

test('a known baseModel (canonical key or alias) reaches dispatch unchanged', async () => {
  for (const baseModel of ['flux2-klein-4b', 'klein-4b', 'krea2-turbo', 'zimage']) {
    const h = harness()
    await assert.rejects(
      () => h.api.invokeFlow(CALLER, { modusId: MODUS_AITOOLKIT_TRAINING.id }, { ...BASE_ADITUS, baseModel }),
      (err: unknown) => err instanceof Error && err.message === REACHED_DISPATCH,
    )
    const inceptio = h.dispatched()
    assert.ok(inceptio, `dispatch was reached for baseModel '${baseModel}'`)
  }
})

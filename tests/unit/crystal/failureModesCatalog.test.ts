// =============================================================================
// failureModesCatalog — docs/ops/failure-modes.md never falls behind the table
// =============================================================================
//
// `scripts/report-failures.ts --against docs/ops/failure-modes.md` only fails on a class
// a 90-day production window actually printed — so a quiet production window hides a
// catalog that fell behind `retryVerdict.ts`'s table. This test does not need any
// production data: `failureClass()` can only ever return a `FAILURE_MODES` nomen, the typed
// `ipless-host` marker's name (itself a nomen), or `unclassified` — a closed set, entirely
// knowable from the two source files — so every one of them is asserted present here,
// regardless of what has or hasn't failed in the last 90 days.
// =============================================================================

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FAILURE_MODES } from '../../../src/lib/retryVerdict.js'
import { parseFailureModesCatalog } from '../../../scripts/report-failures.js'

const DOC_PATH = new URL('../../../docs/ops/failure-modes.md', import.meta.url)

test('every FAILURE_MODES row, plus unclassified, has a catalog entry', () => {
  const catalog = parseFailureModesCatalog(readFileSync(DOC_PATH, 'utf8'))
  const required = [...FAILURE_MODES.map(r => r.nomen), 'unclassified']
  for (const nomen of required) {
    assert.ok(nomen in catalog, `'${nomen}' is a failureClass() answer with no entry in docs/ops/failure-modes.md`)
  }
})

test('every catalog entry is fixed (with a PR) or answered — no third status', () => {
  const catalog = parseFailureModesCatalog(readFileSync(DOC_PATH, 'utf8'))
  for (const [nomen, entry] of Object.entries(catalog)) {
    assert.ok(entry.status === 'fixed' || entry.status === 'answered', `'${nomen}' has an unrecognised status`)
    if (entry.status === 'fixed') {
      assert.ok(entry.pr, `'${nomen}' is marked fixed but names no PR`)
    }
  }
})

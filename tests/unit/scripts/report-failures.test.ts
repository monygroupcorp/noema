import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyFailures,
  parseFailureModesCatalog,
  unlistedClasses,
} from '../../../scripts/report-failures.js'

test('classifyFailures groups by the retryVerdict table, most-frequent first', () => {
  const out = classifyFailures([
    { message: "Unable to find lora with name 'a'" },
    { message: "Unable to find lora with name 'b'" },
    { message: 'RunPod pod provision failed: no capacity' },
  ])
  assert.deepEqual(out.map(c => c.errorClass), ['lora-missing', 'provision-failed'])
  assert.equal(out[0].count, 2)
  assert.equal(out[1].count, 1)
})

test('classifyFailures ties break alphabetically, for a stable report', () => {
  const out = classifyFailures([
    { message: 'RunPod pod provision failed: no capacity' },
    { message: "Unable to find lora with name 'a'" },
  ])
  assert.deepEqual(out.map(c => c.errorClass), ['lora-missing', 'provision-failed'])
})

test('classifyFailures: a message no row recognises is honestly unclassified, not dropped', () => {
  const out = classifyFailures([{ message: 'a brand new failure nobody has classified' }, {}])
  assert.equal(out.length, 1)
  assert.equal(out[0].errorClass, 'unclassified')
  assert.equal(out[0].count, 2)
})

test('classifyFailures: empty input is an empty report, not an error', () => {
  assert.deepEqual(classifyFailures([]), [])
})

test('parseFailureModesCatalog reads one heading per class, fixed with its PR or answered without one', () => {
  const md = `# Failure modes

## provision-failed — answered
The provider had no capacity. The platform already retries; this is what survived every retry.

## model-download-failed — fixed (#809)
Root-caused and shipped.
`
  const catalog = parseFailureModesCatalog(md)
  assert.deepEqual(catalog['provision-failed'], { status: 'answered' })
  assert.deepEqual(catalog['model-download-failed'], { status: 'fixed', pr: '809' })
  assert.equal(Object.keys(catalog).length, 2)
})

test('parseFailureModesCatalog: an empty or heading-less doc is an empty catalog', () => {
  assert.deepEqual(parseFailureModesCatalog('# Failure modes\n\nNothing here yet.\n'), {})
})

test('unlistedClasses names exactly the printed classes the catalog does not have, sorted', () => {
  const counts = classifyFailures([
    { message: "Unable to find lora with name 'a'" },
    { message: 'RunPod pod provision failed: no capacity' },
    { message: 'a brand new failure nobody has classified' },
  ])
  const catalog = parseFailureModesCatalog('## provision-failed — answered\nprose\n')
  assert.deepEqual(unlistedClasses(counts, catalog), ['lora-missing', 'unclassified'])
})

test('unlistedClasses: every printed class catalogued is an empty list, not undefined/falsy noise', () => {
  const counts = classifyFailures([{ message: 'RunPod pod provision failed: no capacity' }])
  const catalog = parseFailureModesCatalog('## provision-failed — answered\nprose\n')
  assert.deepEqual(unlistedClasses(counts, catalog), [])
})

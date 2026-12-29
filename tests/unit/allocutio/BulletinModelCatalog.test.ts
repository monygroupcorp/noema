import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BulletinModelCatalog } from '../../../src/allocutio/telegram/BulletinModelCatalog.js'
import type { Intellarum } from '../../../src/types/intelligendi.js'
import type { Fundamentorum, Fundamentum } from '../../../src/types/fundamentum.js'

/** Every fixture record has a download address unless a test says otherwise: a record without one is
 *  a name with no file, and the picker no longer offers those (see the addressless tests below). */
const SRC = [{ provenance: 'miladystation', uri: 'https://example.com/w.safetensors' }]
const CATALOG = [
  { id: 'intella.flux-schnell', nomen: 'FLUX.1 Schnell', genus: 'model', sources: SRC, architectura: 'dit', dest: 'unet/flux.safetensors', sizeGb: 24 },
  { id: 'intella.flux-vae', nomen: 'FLUX VAE', genus: 'embedding', sources: SRC, architectura: 'vae', dest: 'vae/ae.safetensors', sizeGb: 0.3 },
  { id: 'intella.clip-l', nomen: 'CLIP-L (text encoder)', genus: 'embedding', sources: SRC, architectura: 'transformer', dest: 'clip/clip_l.safetensors' },
  { id: 'intella.sd15', nomen: 'Stable Diffusion 1.5', genus: 'model', sources: SRC, architectura: 'sd15', dest: 'checkpoints/v1-5-pruned-emaonly.safetensors' },
  { id: 'intella.smollm2', nomen: 'SmolLM2 135M Instruct', genus: 'model', sources: SRC, architectura: 'gguf', dest: 'gguf/smollm2.gguf', sizeGb: 0.145 },
  { id: 'l1', nomen: 'drifella', genus: 'lora', sources: SRC, dest: 'loras/drifella.safetensors', tags: [{ tag: 'flux' }] },
  // A legacy LoRA migrated without a download URL: keeps its name and trigger word, has no file.
  { id: '6840901d0c6e432ada9d099e', nomen: 'ghostlora', genus: 'lora', sources: [], dest: 'models/loras/ghost.safetensors', trigger: 'ghost', tags: [{ tag: 'flux' }] },
]
const intellarum = {
  async list() { return CATALOG as never },
  async find(id: string) { return (CATALOG.find(c => c.id === id) ?? null) as never },
} as unknown as Intellarum

// Two canonical fundamenta — the substrates /arm projects (a ComfyUI flux stack + a llama.cpp LLM).
const FUNDS: Fundamentum[] = [
  {
    id: 'flux-comfyui', versio: '1.0.0', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }, { id: 'intella.flux-vae', role: 'vae' }],
    vramGb: 24, canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
  {
    id: 'smollm-llama', versio: '1.0.0', imageId: 'ghcr.io/ggml', imageVersion: 'srv', runtime: 'llama.cpp',
    intellae: [{ id: 'intella.smollm2', role: 'gguf' }],
    vramGb: 1, canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
]
const fundamentorum = {
  async list() { return FUNDS as never },
  async find(id: string) { return (FUNDS.find(f => f.id === id) ?? null) as never },
  async register() {},
} as unknown as Fundamentorum
const sender = { async sendMessage() { return { message_id: 1 } } }
const cat = () => new BulletinModelCatalog({ intellarum, fundamentorum, sender })

test('listFlows projects one card per canonical Fundamentum, carrying its id, family + runtime', async () => {
  const flows = await cat().listFlows()
  const byLabel = Object.fromEntries(flows.map(f => [f.label, f]))
  assert.equal(byLabel['FLUX'].id, 'flux-comfyui', 'card id is the fundament id (not the family)')
  assert.equal(byLabel['FLUX'].familia, 'flux', 'familia scopes the LoRA picker (armBase)')
  assert.equal(byLabel['FLUX'].config, 'ComfyUI', 'runtime comes from the fundament')
  assert.equal(byLabel['SmolLM2'].id, 'smollm-llama')
  assert.equal(byLabel['SmolLM2'].familia, 'smollm')
  assert.equal(byLabel['SmolLM2'].config, 'llama.cpp')
  assert.equal(flows.at(-1)?.id, 'custom', 'Custom is last')
})

test("the card lists the fundament's resolved weight manifest (names, not ids)", async () => {
  const flows = await cat().listFlows()
  assert.deepEqual(flows.find(f => f.label === 'FLUX')!.models, ['FLUX.1 Schnell', 'FLUX VAE'])
  const smol = flows.find(f => f.label === 'SmolLM2')!
  assert.deepEqual(smol.models, ['SmolLM2 135M Instruct'])
  assert.match(smol.blurb ?? '', /llama\.cpp/, 'blurb names the runtime')
})

test('the card surfaces LoRA availability for its family', async () => {
  const flows = await cat().listFlows()
  assert.match(flows.find(f => f.label === 'FLUX')!.blurb ?? '', /1 LoRA/, 'one flux LoRA (drifella) available')
  assert.doesNotMatch(flows.find(f => f.label === 'SmolLM2')!.blurb ?? '', /LoRA/, 'no LoRAs for the LLM family')
})

test('no fundamentorum → only the Custom card (nothing to project)', async () => {
  const flows = await new BulletinModelCatalog({ intellarum, sender }).listFlows()
  assert.deepEqual(flows, [{ id: 'custom', label: 'Custom' }])
})

test('imageLabel maps a raw OCI ref to a friendly label (no bare URL to auto-link)', () => {
  const c = cat()
  assert.equal(c.imageLabel('ghcr.io/ggml-org/llama.cpp:server-cuda'), 'llama.cpp server (CUDA)')
  assert.equal(c.imageLabel('runpod/pytorch:2.4.0-cuda12.4'), 'PyTorch 2.4 · CUDA 12.4')
  assert.doesNotMatch(c.imageLabel('ghcr.io/unknown/thing:tag'), /ghcr\.io/, 'unknown ref drops the registry host')
})

test('an image advertises the SET of runtimes it can serve (capability, not 1:1)', async () => {
  const c = cat()
  const images = c.listImages()
  assert.equal(images.length, 2, 'two images on offer')
  const comfy = images.find(i => /PyTorch/.test(i))!
  const llama = images.find(i => /llama/.test(i))!
  assert.deepEqual(c.configsForImage(comfy), ['ComfyUI', 'llama.cpp'], 'the general image can host both')
  assert.deepEqual(c.configsForImage(llama), ['llama.cpp'], 'the lean image is single-runtime')
})

test('resolveTriggers with a base family defers to the crystal triggerMap (familia-keyed)', async () => {
  // The studio is armed to FLUX → resolution must go through triggerMap('flux'), NOT a tag scan.
  const lora = { id: 'l1', nomen: 'drifella', genus: 'lora', sources: SRC, dest: 'loras/drifella.safetensors', trigger: 'drifella' }
  let askedFamilia: string | undefined
  const ir = {
    async list() { throw new Error('list() must not be used on the family path') },
    async find() { return null },
    async triggerMap(familia: string) {
      askedFamilia = familia
      return new Map([['drifella', [lora]]]) as never
    },
  } as unknown as Intellarum

  const { matched, unmatched } = await new BulletinModelCatalog({ intellarum: ir, sender })
    .resolveTriggers('drifella, nope', { family: 'flux' })

  assert.equal(askedFamilia, 'flux', 'queried the trigger map for the studio family')
  assert.deepEqual(matched.map(m => m.nomen), ['drifella'])
  assert.deepEqual(unmatched, ['nope'])
})

test('resolveTriggers without a family falls back to a flat scan over all LoRAs', async () => {
  const withTriggers = [
    ...CATALOG,
    { id: 'l2', nomen: 'painterly', genus: 'lora', sources: SRC, dest: 'loras/painterly.safetensors', trigger: 'painterly, oilpaint' },
  ]
  const ir = {
    async list() { return withTriggers as never },
    async find() { return null },
    async triggerMap() { throw new Error('triggerMap must not be used without a family') },
  } as unknown as Intellarum

  const { matched, unmatched } = await new BulletinModelCatalog({ intellarum: ir, sender })
    .resolveTriggers('oilpaint missing', {})

  assert.deepEqual(matched.map(m => m.nomen), ['painterly'], 'a comma-split alias resolves')
  assert.deepEqual(unmatched, ['missing'])
})

test('the card carries the VRAM footprint declared on the fundament', async () => {
  const flows = await cat().listFlows()
  assert.equal(flows.find(f => f.label === 'FLUX')?.vramGb, 24, 'from Fundamentum.vramGb')
  assert.equal(flows.find(f => f.label === 'SmolLM2')?.vramGb, 1)
})

test('vramGb falls back to summing the resolved weight sizes when the fundament omits it', async () => {
  const noVram: Fundamentum[] = [{
    id: 'flux-comfyui', versio: '1.0.0', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }, { id: 'intella.flux-vae', role: 'vae' }],
    canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  }]
  const fr = { async list() { return noVram as never }, async find() { return noVram[0] as never }, async register() {} } as unknown as Fundamentorum
  const flows = await new BulletinModelCatalog({ intellarum, fundamentorum: fr, sender }).listFlows()
  assert.equal(flows.find(f => f.label === 'FLUX')?.vramGb, 24.3, 'sum of resolved weight sizes (24 + 0.3)')
})

// ── Directed compatibility: two substrates, one derived family ────────────────
// The Kontext edit stack and the schnell stack both derive `familia: 'flux'` (the Kontext unet is a
// flux-stack model), so the family string alone cannot tell the two studios apart. The Kontext
// substrate DECLARES `acceptsFamiliae: ['flux','kontext']`; the schnell one declares nothing. The
// accepted set is therefore carried on the card and handed to the trigger map — which is what keeps
// a Kontext-trained LoRA out of a schnell studio while still offering it in a Kontext one.

const DIRECTED_CATALOG = [
  { id: 'intella.flux-schnell', nomen: 'FLUX.1 Schnell', genus: 'model', sources: SRC, familia: 'flux', dest: 'unet/flux.safetensors', sizeGb: 24 },
  { id: 'intella.flux-kontext', nomen: 'FLUX.1 Kontext', genus: 'model', sources: SRC, familia: 'flux', dest: 'unet/kontext.safetensors', sizeGb: 24 },
  { id: 'lora.flux', nomen: 'flux-lora', genus: 'lora', sources: SRC, familia: 'flux', dest: 'loras/flux-lora.safetensors', trigger: 'fluxtrig' },
  { id: 'lora.kontext', nomen: 'kontext-lora', genus: 'lora', sources: SRC, familia: 'kontext', dest: 'loras/kontext-lora.safetensors', trigger: 'kontexttrig' },
]

const DIRECTED_FUNDS: Fundamentum[] = [
  {
    id: 'flux-comfyui', versio: '1.0.0', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }],
    canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
  {
    id: 'flux-kontext-comfyui', versio: '1.0.0', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-kontext', role: 'unet' }],
    acceptsFamiliae: ['flux', 'kontext'],
    canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
]

/** Family-keyed like `MongoIntella.triggerMap`: a single family matches by equality, a SET by
 *  membership — so a LoRA is only reachable when its familia is in the requested set. */
function directedCatalog() {
  const ir = {
    async list() { return DIRECTED_CATALOG as never },
    async find(id: string) { return (DIRECTED_CATALOG.find(c => c.id === id) ?? null) as never },
    async triggerMap(familia: string | string[]) {
      const accepted = new Set(Array.isArray(familia) ? familia : [familia])
      const map = new Map<string, unknown[]>()
      for (const i of DIRECTED_CATALOG) {
        if (i.genus !== 'lora' || !accepted.has(i.familia)) continue
        map.set(i.trigger!, [i])
      }
      return map as never
    },
  } as unknown as Intellarum
  const fr = {
    async list() { return DIRECTED_FUNDS as never },
    async find(id: string) { return (DIRECTED_FUNDS.find(f => f.id === id) ?? null) as never },
    async register() {},
  } as unknown as Fundamentorum
  return new BulletinModelCatalog({ intellarum: ir, fundamentorum: fr, sender })
}

/** Arm a studio from its card the way the bulletin does, then resolve trigger words in it. */
async function offeredIn(fundamentumId: string, text: string): Promise<string[]> {
  const c = directedCatalog()
  const card = (await c.listFlows()).find(f => f.id === fundamentumId)!
  const scope = card.acceptsFamiliae?.length ? { family: card.acceptsFamiliae } : { family: card.familia! }
  const { matched } = await c.resolveTriggers(text, scope)
  return matched.map(m => m.nomen)
}

test('the card carries the accepted-familiae SET, not just the derived family', async () => {
  const flows = await directedCatalog().listFlows()
  const schnell = flows.find(f => f.id === 'flux-comfyui')!
  const kontext = flows.find(f => f.id === 'flux-kontext-comfyui')!
  assert.equal(schnell.familia, 'flux')
  assert.equal(kontext.familia, 'flux', 'both substrates derive the same family — the string cannot separate them')
  assert.deepEqual(schnell.acceptsFamiliae, ['flux'], 'undeclared → its own family, i.e. the existing behaviour')
  assert.deepEqual(kontext.acceptsFamiliae, ['flux', 'kontext'], 'own family unioned with the declaration')
})

test('a kontext studio offers a kontext LoRA AND a flux LoRA', async () => {
  assert.deepEqual(
    (await offeredIn('flux-kontext-comfyui', 'kontexttrig fluxtrig')).sort(),
    ['flux-lora', 'kontext-lora'],
    'acceptance is directed: the kontext substrate consumes both',
  )
})

test('a schnell studio offers the flux LoRA and NOT the kontext one', async () => {
  const offered = await offeredIn('flux-comfyui', 'kontexttrig fluxtrig')
  assert.deepEqual(offered, ['flux-lora'], 'a plain flux substrate consumes only flux LoRAs')
  assert.ok(!offered.includes('kontext-lora'), 'the kontext LoRA is not on offer here')
})

test('an empty accepted set is treated as no scope, not as a scope matching nothing', async () => {
  const c = directedCatalog()
  const { matched } = await c.resolveTriggers('fluxtrig kontexttrig', { family: [] })
  assert.deepEqual(matched.map(m => m.nomen).sort(), ['flux-lora', 'kontext-lora'], 'falls back to the flat scan')
})

// ── one card per fundament id, newest versio, its own name ───────────────────

/** Two canonical versions of ONE id, plus a second fundament of the SAME derived family.
 *  `acceptsFamiliae` differs between the versions — the field whose loss is user-visible, so the
 *  assertion says WHICH version resolved rather than just how many cards came back. */
const VERSIONED: Fundamentum[] = [
  {
    id: 'flux-comfyui', versio: '1.0.0', nomen: 'FLUX · ComfyUI', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }, { id: 'intella.flux-vae', role: 'vae' }],
    canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
  {
    id: 'flux-comfyui', versio: '1.1.0', nomen: 'FLUX · ComfyUI', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }, { id: 'intella.flux-vae', role: 'vae' }],
    acceptsFamiliae: ['flux', 'edit'], canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
  {
    id: 'flux-edit-comfyui', versio: '1.1.0', nomen: 'FLUX Edit · ComfyUI', imageId: 'runpod/pytorch', imageVersion: '2.4', runtime: 'ComfyUI',
    intellae: [{ id: 'intella.flux-schnell', role: 'unet' }],
    acceptsFamiliae: ['flux', 'edit'], canonica: true, natum: new Date('2025-01-01'), mutatum: new Date('2025-01-01'),
  },
]
const catOf = (funds: Fundamentum[]) => new BulletinModelCatalog({
  intellarum,
  fundamentorum: { async list() { return funds as never }, async find() { return funds[0] as never }, async register() {} } as unknown as Fundamentorum,
  sender,
})

test('two canonical versions of one fundament id produce ONE card, resolved to the newest versio', async () => {
  const flows = await catOf(VERSIONED).listFlows()
  const cards = flows.filter(f => f.id === 'flux-comfyui')
  assert.equal(cards.length, 1, 'one card per fundament id, not one per stored version')
  assert.deepEqual(cards[0].acceptsFamiliae, ['flux', 'edit'], 'the card carries the NEWEST version’s declared set')
})

test('versio ordering is by numeric segment, so 1.10.0 beats 1.9.0 (a string compare gets this backwards)', async () => {
  const two: Fundamentum[] = [
    { ...VERSIONED[1], versio: '1.10.0', acceptsFamiliae: ['flux', 'edit'] },
    { ...VERSIONED[1], versio: '1.9.0', acceptsFamiliae: ['flux'] },
  ]
  const flows = await catOf(two).listFlows()
  const card = flows.find(f => f.id === 'flux-comfyui')!
  assert.deepEqual(card.acceptsFamiliae, ['flux', 'edit'], '1.10.0 is newer than 1.9.0')
  // …and the same holds when the newer document is listed second.
  const reversed = await catOf([two[1], two[0]]).listFlows()
  assert.deepEqual(reversed.find(f => f.id === 'flux-comfyui')!.acceptsFamiliae, ['flux', 'edit'], 'order-independent')
})

test('a fundament with no parseable versio never displaces one that has it', async () => {
  const flows = await catOf([
    { ...VERSIONED[1], versio: 'latest', acceptsFamiliae: ['flux'] },
    { ...VERSIONED[1], versio: '1.1.0', acceptsFamiliae: ['flux', 'edit'] },
  ]).listFlows()
  assert.deepEqual(flows.find(f => f.id === 'flux-comfyui')!.acceptsFamiliae, ['flux', 'edit'], 'unparseable versio sorts last')
})

test('two fundamenta of the SAME family get DIFFERENT labels — each its own nomen, runtime suffix stripped', async () => {
  const flows = await catOf(VERSIONED).listFlows()
  const labels = flows.filter(f => f.id !== 'custom').map(f => f.label)
  assert.deepEqual(labels, ['FLUX', 'FLUX Edit'], 'labelled by nomen, not by the family both derive')
  assert.equal(new Set(labels).size, labels.length, 'same-family substrates stay distinguishable')
})

test('the runtime suffix is stripped only when it names the fundament’s own runtime', async () => {
  const flows = await catOf([
    { ...VERSIONED[0], id: 'a', nomen: 'Base image (weightless)' },                       // no separator at all
    { ...VERSIONED[0], id: 'b', nomen: 'Sampler · experimental', runtime: 'ComfyUI' }, // tail is not the runtime
    { ...VERSIONED[0], id: 'c', nomen: 'Text · llama.cpp', runtime: 'llama.cpp' },     // tail IS the runtime
  ]).listFlows()
  const byId = Object.fromEntries(flows.map(f => [f.id, f.label]))
  assert.equal(byId['a'], 'Base image (weightless)', 'no separator → untouched')
  assert.equal(byId['b'], 'Sampler · experimental', 'a meaningful tail survives')
  assert.equal(byId['c'], 'Text', 'the runtime suffix goes — the blurb already names it')
})

test('a nomen-less fundament still falls back to its base-family name', async () => {
  const flows = await catOf([{ ...VERSIONED[0], nomen: undefined }]).listFlows()
  assert.equal(flows.find(f => f.id === 'flux-comfyui')!.label, 'FLUX', 'baseFamilyName remains the fallback')
})

// ---------------------------------------------------------------------------
// A record with no download address is a name without a file. The Compiler refuses it when a run
// reaches it, so the picker must not offer it in the first place — in the mount list, in search,
// or as the LoRA a trigger word resolves to.
// ---------------------------------------------------------------------------

test('listMount does not offer a LoRA with no download address', async () => {
  const { items } = await cat().listMount('loras', {})
  assert.deepEqual(items.map(i => i.nomen), ['drifella'], 'ghostlora is not on offer')
})

test('the /arm card counts only the LoRAs a pod could fetch', async () => {
  const flows = await cat().listFlows()
  assert.match(flows.find(f => f.label === 'FLUX')!.blurb ?? '', /1 LoRA/, 'ghostlora does not count')
})

test('search does not surface a LoRA with no download address', async () => {
  assert.deepEqual(await cat().search('ghost'), [])
  assert.deepEqual((await cat().search('drif')).map(i => i.nomen), ['drifella'])
})

test('a trigger word whose only LoRA has no download address goes unmatched (flat scan)', async () => {
  const { matched, unmatched } = await cat().resolveTriggers('ghost drifella', {})
  assert.deepEqual(matched, [], 'drifella carries no trigger; ghost resolves to nothing usable')
  assert.deepEqual(unmatched, ['ghost', 'drifella'])
})

test('on the family path a trigger word skips the addressless LoRA and takes one with a file', async () => {
  const orphan  = { id: 'x1', nomen: 'orphan',  genus: 'lora', sources: [], dest: 'loras/o.safetensors', trigger: 'twin' }
  const healthy = { id: 'x2', nomen: 'healthy', genus: 'lora', sources: SRC, dest: 'loras/h.safetensors', trigger: 'twin' }
  const ir = {
    async list() { throw new Error('list() must not be used on the family path') },
    async find() { return null },
    async triggerMap() { return new Map([['twin', [orphan, healthy]], ['lonely', [orphan]]]) as never },
  } as unknown as Intellarum
  const { matched, unmatched } = await new BulletinModelCatalog({ intellarum: ir, sender }).resolveTriggers('twin lonely', { family: 'flux' })
  assert.deepEqual(matched.map(m => m.nomen), ['healthy'])
  assert.deepEqual(unmatched, ['lonely'])
})

// ── Generation hold ──────────────────────────────────────────────────────────────────────────
//
// A held LoRA (`Intella.disabled`, e.g. CHEESEWORLD pending the Qwen-Image-2.1 commercial grant)
// has a perfectly good download address, so the addressless-filter tests above don't touch it —
// it needs its own exclusion. Mod • → Add stamps whatever these three return straight onto
// `pinnedModels` with no further resolution (`TelegramAllocutio._enterExecute`), so this picker
// IS the only gate a held model sees on the chat surface, same as the addressless one already is.

const HELD_LORA = { id: 'intella.held-lora', nomen: 'held-lora', genus: 'lora', sources: SRC, dest: 'loras/held.safetensors', trigger: 'heldtrig', tags: [{ tag: 'flux' }], disabled: true }

test('listMount does not offer a held (disabled) LoRA, same as an addressless one', async () => {
  const ir = { async list() { return [...CATALOG, HELD_LORA] as never }, async find() { return null } } as unknown as Intellarum
  const { items } = await new BulletinModelCatalog({ intellarum: ir, fundamentorum, sender }).listMount('loras', {})
  assert.ok(!items.some(i => i.nomen === 'held-lora'), 'the held LoRA is not on offer')
  assert.ok(items.some(i => i.nomen === 'drifella'), 'an unheld LoRA still is')
})

test('search does not surface a held (disabled) LoRA', async () => {
  const ir = { async list() { return [...CATALOG, HELD_LORA] as never }, async find() { return null } } as unknown as Intellarum
  assert.deepEqual(await new BulletinModelCatalog({ intellarum: ir, fundamentorum, sender }).search('held'), [])
})

test('a trigger word whose only LoRA is held goes unmatched (flat scan, no family armed)', async () => {
  const ir = { async list() { return [...CATALOG, HELD_LORA] as never }, async find() { return null } } as unknown as Intellarum
  const { matched, unmatched } = await new BulletinModelCatalog({ intellarum: ir, fundamentorum, sender }).resolveTriggers('heldtrig drifella', {})
  assert.ok(!matched.some(m => m.nomen === 'held-lora'), 'the held LoRA never resolves by trigger')
  assert.ok(unmatched.includes('heldtrig'))
})

test('detail() resolves undefined for a held (disabled) model, even by its exact id', async () => {
  const ir = { async list() { return [] as never }, async find(id: string) { return id === HELD_LORA.id ? (HELD_LORA as never) : null } } as unknown as Intellarum
  const detail = await new BulletinModelCatalog({ intellarum: ir, fundamentorum, sender }).detail(HELD_LORA.id)
  assert.equal(detail, undefined)
})

test('on the family path a trigger word skips a held LoRA and takes an unheld one carrying the same alias', async () => {
  const held   = { id: 'h1', nomen: 'held',   genus: 'lora', sources: SRC, dest: 'loras/h.safetensors', trigger: 'twin', disabled: true }
  const normal = { id: 'h2', nomen: 'normal', genus: 'lora', sources: SRC, dest: 'loras/n.safetensors', trigger: 'twin' }
  const ir = {
    async list() { throw new Error('list() must not be used on the family path') },
    async find() { return null },
    async triggerMap() { return new Map([['twin', [held, normal]], ['heldonly', [held]]]) as never },
  } as unknown as Intellarum
  const { matched, unmatched } = await new BulletinModelCatalog({ intellarum: ir, sender }).resolveTriggers('twin heldonly', { family: 'flux' })
  assert.deepEqual(matched.map(m => m.nomen), ['normal'])
  assert.deepEqual(unmatched, ['heldonly'])
})

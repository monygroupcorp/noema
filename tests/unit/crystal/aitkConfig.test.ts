// The modus owns the training config: buildAitkConfig turns {dataset, trigger, baseModel,
// steps} into the ai-toolkit ui_trainer yaml from a per-base-model preset. Deterministic.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAitkConfig, resolveBasePreset, canonicalFamilia, buildAitkCaptionConfig, DEFAULT_CAPTION_PROMPT, deriveSamplePrompts, parseSamplePrompts, DEFAULT_SAMPLE_PROMPTS } from '../../../src/crystal/aitkConfig.js'

test('buildAitkConfig: user knobs + klein-4b preset → a complete ui_trainer config', () => {
  const yaml = buildAitkConfig({ name: 'koh', datasetPath: '/mnt/data/datasets/koh', triggerWord: 'koh', baseModel: 'flux2-klein-4b', steps: 500 })

  assert.match(yaml, /type: 'ui_trainer'/)                  // the SQLite-writing trainer the cursor polls
  assert.match(yaml, /name: "koh"/)
  assert.match(yaml, /trigger_word: "koh"/)
  assert.match(yaml, /folder_path: "\/mnt\/data\/datasets\/koh"/)
  assert.match(yaml, /steps: 500/)
  assert.match(yaml, /save_every: 250/)                     // default min(steps, 250)
  assert.match(yaml, /sample_every: 500/)                   // default = steps → one preview set at the end
  assert.match(yaml, /- "\[trigger\], a character portrait"/) // default sample-prompt gallery (trigger-substituted)
  assert.match(yaml, /name_or_path: "black-forest-labs\/FLUX\.2-klein-base-4B"/)
  assert.match(yaml, /arch: "flux2_klein_4b"/)
  assert.match(yaml, /sqlite_db_path: "\/aitk\/aitk_db\.db"/)
  assert.match(yaml, /training_folder: "\/aitk\/output"/)
  assert.match(yaml, /linear: 32/)                          // preset default rank
})

test('buildAitkConfig: aliases resolve, and overrides win over preset defaults', () => {
  assert.equal(resolveBasePreset('klein-4b').arch, 'flux2_klein_4b')      // alias → canonical
  const yaml = buildAitkConfig({ name: 'r', datasetPath: '/d', triggerWord: 't', baseModel: 'klein', steps: 1200, saveEvery: 400, rank: 16 })
  assert.match(yaml, /steps: 1200/)
  assert.match(yaml, /save_every: 400/)
  assert.match(yaml, /linear: 16/)
  assert.match(yaml, /linear_alpha: 16/)
})

test('buildAitkConfig: resumeFrom emits network.pretrained_lora_path (weights-only resume); absent otherwise', () => {
  const resumed = buildAitkConfig({ name: 'r', datasetPath: '/d', triggerWord: 't', baseModel: 'klein-4b', steps: 500, resumeFrom: '/aitk/resume.safetensors' })
  assert.match(resumed, /pretrained_lora_path: "\/aitk\/resume\.safetensors"/)
  const fresh = buildAitkConfig({ name: 'r', datasetPath: '/d', triggerWord: 't', baseModel: 'klein-4b', steps: 500 })
  assert.doesNotMatch(fresh, /pretrained_lora_path/)
})

test('buildAitkConfig: qwen-image-2.1 preset — arch, pre-quantized convrot8 qtype/qtype_te, shift timestep, CFG-1 sampling', () => {
  assert.equal(resolveBasePreset('qwen2.1').arch, 'qwen_image_2')          // alias → canonical
  const yaml = buildAitkConfig({ name: 'hb', datasetPath: '/d', triggerWord: 'hbq', baseModel: 'qwen-image-2.1', steps: 2000 })
  assert.match(yaml, /name_or_path: "Comfy-Org\/Qwen-Image-2\.1"/)
  assert.match(yaml, /arch: "qwen_image_2"/)
  assert.match(yaml, /qtype: "convrot8"/)
  assert.match(yaml, /qtype_te: "convrot8"/)
  assert.match(yaml, /timestep_type: "shift"/)
  assert.match(yaml, /guidance_scale: 1/)
  assert.equal(canonicalFamilia('qwen-image-2.1'), 'qwen-image-2')
})

test('buildAitkConfig: other presets keep their existing timestep/guidance/qtype_te-absent defaults', () => {
  const yaml = buildAitkConfig({ name: 'koh', datasetPath: '/d', triggerWord: 'koh', baseModel: 'klein-4b', steps: 500 })
  assert.match(yaml, /timestep_type: "weighted"/)
  assert.match(yaml, /guidance_scale: 4/)
  assert.doesNotMatch(yaml, /qtype_te:/)
})

test('buildAitkConfig: an unknown base model is a hard error (no silent default)', () => {
  assert.throws(() => buildAitkConfig({ name: 'r', datasetPath: '/d', triggerWord: 't', baseModel: 'sdxl-not-seeded', steps: 100 }), /unknown baseModel/)
})

test('buildAitkCaptionConfig: Qwen3VL captioner extension job, gap-fill only, pod dataset dir', () => {
  const yaml = buildAitkCaptionConfig({ datasetPath: '/aitk/dataset' })
  assert.match(yaml, /job: extension/)
  assert.match(yaml, /type: Qwen3VLCaptioner/)
  assert.match(yaml, /model_name_or_path: "Qwen\/Qwen3-VL-8B-Instruct"/)
  assert.match(yaml, /path_to_caption: "\/aitk\/dataset"/)
  assert.match(yaml, /recaption: false/)                    // images with a .txt are skipped
  assert.match(yaml, /caption_extension: "txt"/)
  assert.match(yaml, /max_new_tokens: 256/)
  assert.ok(yaml.includes(DEFAULT_CAPTION_PROMPT))
})

test('buildAitkCaptionConfig: overrides win (model, prompt, tokens)', () => {
  const yaml = buildAitkCaptionConfig({ datasetPath: '/d', model: 'Qwen/Qwen3-VL-4B', captionPrompt: 'tag it', maxNewTokens: 64 })
  assert.match(yaml, /model_name_or_path: "Qwen\/Qwen3-VL-4B"/)
  assert.match(yaml, /caption_prompt: "tag it"/)
  assert.match(yaml, /max_new_tokens: 64/)
})

test('deriveSamplePrompts: first n dataset captions, [trigger]-prefixed; falls back to defaults', () => {
  const p = deriveSamplePrompts(['a cat on a roof', undefined, '  ', 'a dog in a [trigger] hat', 'x', 'y'], 3)
  assert.deepEqual(p, ['[trigger], a cat on a roof', 'a dog in a [trigger] hat', '[trigger], x'])  // skips empties, keeps existing [trigger], caps at n
  assert.deepEqual(deriveSamplePrompts([undefined, '']), DEFAULT_SAMPLE_PROMPTS)                    // no captions → defaults
})

test('parseSamplePrompts: a JSON array of strings, else undefined', () => {
  assert.deepEqual(parseSamplePrompts('["a","b"]'), ['a', 'b'])
  assert.equal(parseSamplePrompts('[]'), undefined)
  assert.equal(parseSamplePrompts('not json'), undefined)
  assert.equal(parseSamplePrompts('[1,2]'), undefined)
  assert.equal(parseSamplePrompts(undefined), undefined)
})

test('buildAitkConfig: dataset-derived sample prompts land in the yaml', () => {
  const yaml = buildAitkConfig({ name: 'k', datasetPath: '/d', triggerWord: 'koh', baseModel: 'klein-4b', steps: 500,
    samplePrompts: ['[trigger], a koh by the sea'] })
  assert.match(yaml, /- "\[trigger\], a koh by the sea"/)
})

test('buildAitkConfig is deterministic — identical inputs, identical yaml', () => {
  const a = buildAitkConfig({ name: 'koh', datasetPath: '/d', triggerWord: 'koh', baseModel: 'flux2-klein-4b', steps: 500 })
  const b = buildAitkConfig({ name: 'koh', datasetPath: '/d', triggerWord: 'koh', baseModel: 'flux2-klein-4b', steps: 500 })
  assert.equal(a, b)
})

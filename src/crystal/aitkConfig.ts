// =============================================================================
// aitkConfig — generate an ai-toolkit training yaml from high-level inputs
// =============================================================================
//
// The modus owns the config. A user brings a DATASET (images, and sometimes
// captions) + a few knobs (trigger word, base model, steps) — never a hand-authored
// training yaml. `buildAitkConfig` turns those into the full ostris/ai-toolkit
// `ui_trainer` config (the proven klein-4b low-VRAM shape), keyed by a per-base-model
// PRESET (the model block + quantization + sensible defaults). New base models = new
// presets; the user-facing contract stays {dataset, triggerWord, baseModel, steps}.
//
// Pure + deterministic (a fixed-shape template — no yaml dep, hash-stable). The
// filesystem write is the shell (`fsConfigWriter`), like DockerAitkSpawner.
// =============================================================================

/** Per-base-model knobs that the user never sets — the model block + its tuned defaults. */
export interface AitkBasePreset {
  /** HuggingFace repo / path for `model.name_or_path`. */
  nameOrPath: string
  /** ai-toolkit `model.arch`. */
  arch: string
  /** Default multi-res bucketing for this base. */
  resolution: number[]
  /** Default LoRA rank (`network.linear` + `linear_alpha`). */
  rank: number
  /** Default learning rate. */
  lr: number
  /** Low-VRAM quantization block (klein-4b on a 24GB card). */
  quantize: boolean
  quantizeTe: boolean
  lowVram: boolean
  qtype: string
  /** Text-encoder qtype override, when it must differ from `qtype` (e.g. a pre-quantized
   *  repack whose TE and DiT ship in the same int8 format) — else `qtype` covers both. */
  qtypeTe?: string
  /** `train.timestep_type` override — default `'weighted'` (ai-toolkit's general-purpose default). */
  timestepType?: string
  /** `sample.guidance_scale` override — default `4` (CFG). A guidance-distilled/turbo base
   *  samples at `1` (no CFG) regardless of what the LoRA was trained with. */
  sampleGuidanceScale?: number
}

/** Base-model presets. Aliases map to the canonical key. */
export const AITK_BASE_PRESETS: Record<string, AitkBasePreset> = {
  'flux2-klein-4b': {
    nameOrPath: 'black-forest-labs/FLUX.2-klein-base-4B',
    arch: 'flux2_klein_4b',
    resolution: [512, 768, 1024],
    rank: 32,
    lr: 1e-4,
    quantize: true,
    quantizeTe: true,
    lowVram: true,
    qtype: 'qfloat8',
  },
  // Krea 2 RAW (12.9B single_mmdit_large_wide, Qwen3-VL-4B encoder + Qwen-Image VAE). Train the
  // LoRA on RAW; it transfers to Krea 2 Turbo for 8-step inference. qfloat8 + low-VRAM to fit the
  // 12B on a 24GB card. ai-toolkit arch 'krea2'; the arch fills the encoder/VAE defaults.
  'krea2-raw': {
    nameOrPath: 'krea/Krea-2-Raw',
    arch: 'krea2',
    resolution: [512, 768, 1024],
    rank: 32,
    lr: 1e-4,
    quantize: true,
    quantizeTe: true,
    lowVram: true,
    qtype: 'qfloat8',
  },
  // Z-Image (Alibaba Tongyi, 6B S3-DiT, Apache-2.0). Qwen3-4B encoder + Flux VAE (both already local).
  // Train on the base foundation `Tongyi-MAI/Z-Image`; apply on Z-Image-Turbo (8-step) for inference.
  // 6B trains comfortably on 24GB; qfloat8 + low-VRAM kept for headroom. ai-toolkit arch 'zimage'.
  'zimage': {
    nameOrPath: 'Tongyi-MAI/Z-Image',
    arch: 'zimage',
    resolution: [512, 768, 1024],
    rank: 32,
    lr: 1e-4,
    quantize: true,
    quantizeTe: true,
    lowVram: true,
    qtype: 'qfloat8',
  },
  // Qwen-Image-2.1 (Alibaba, 7B single-stream DiT + Qwen3-VL-8B text encoder + RGBA VAE). One
  // checkpoint does both t2i and editing; we train plain t2i (no reference images). `name_or_path`
  // is the Comfy-Org repack (the toolkit's `qwen_image_2` arch reads the DiT/TE/VAE from it); the
  // repack ships pre-quantized int8 convrot, so `qtype`/`qtypeTe` match it exactly rather than
  // re-quantizing. Sampled without CFG (guidance_scale 1) — this base is meant to run at CFG 1.
  // ai-toolkit arch 'qwen_image_2'. LICENSE: Qwen Research License — non-commercial/research use
  // only; see `QWEN_IMAGE_2` in HfUploader.ts and docs/legal/compliance-landscape.md.
  'qwen-image-2.1': {
    nameOrPath: 'Comfy-Org/Qwen-Image-2.1',
    arch: 'qwen_image_2',
    resolution: [512, 768, 1024],
    rank: 32,
    lr: 1e-4,
    quantize: true,
    quantizeTe: true,
    lowVram: true,
    qtype: 'convrot8',
    qtypeTe: 'convrot8',
    timestepType: 'shift',
    sampleGuidanceScale: 1,
  },
}

/** Common aliases → canonical preset key. */
const PRESET_ALIASES: Record<string, string> = {
  'klein-4b': 'flux2-klein-4b',
  'klein': 'flux2-klein-4b',
  'flux2-klein': 'flux2-klein-4b',
  'krea2': 'krea2-raw',
  'krea2-turbo': 'krea2-raw',   // we train on RAW even when targeting Turbo inference
  'krea-turbo': 'krea2-raw',
  'krea': 'krea2-raw',
  'z-image': 'zimage',
  'zimage-turbo': 'zimage',     // train on base, apply on Turbo
  'z-image-turbo': 'zimage',
  'qwen-image-2': 'qwen-image-2.1',
  'qwen2.1': 'qwen-image-2.1',
  'qwen-2.1': 'qwen-image-2.1',
  'qwenimage2.1': 'qwen-image-2.1',
  'qwen_image_2': 'qwen-image-2.1',
}

/**
 * Map a `baseModel` (any preset key or alias) → the canonical LoRA-compat `familia` — the EXACT string
 * the inference base flow carries on its `Intella.familia`, so a trained LoRA stacks via the Coziness
 * MultiLoraLoader regardless of which alias name the trainer was invoked with. triggerMap matches
 * familia by exact equality, so 'krea2'/'krea-turbo'/'krea2-turbo' must all collapse to one key ('krea2')
 * — the base flow's family. Unknown bases fall through to the lowercased baseModel (today's behaviour for
 * flux/sd15/sdxl, where the short baseModel already IS the familia). Used by the training finalizer.
 *
 * FLUX.1 Kontext is its OWN familia ('kontext'), not 'flux', even though the Kontext unet itself is a
 * flux-stack model carrying `familia: 'flux'`. The two fields answer different questions: `Intella.familia`
 * says what a model IS, and a LoRA trained ON Kontext is a Kontext LoRA. Which studios will TAKE it is a
 * separate, DIRECTED statement made by `Fundamentum.acceptsFamiliae` — the Kontext substrate declares
 * `['flux','kontext']`, so it consumes both, while a plain flux substrate consumes only 'flux'. Stamping a
 * Kontext-trained LoRA 'flux' would offer it in every flux studio, which is the acceptance direction that
 * was never declared. The entries below are compat CLASSIFICATION only; there is no ai-toolkit base preset
 * for Kontext (`AITK_BASE_PRESETS`), so an in-house Kontext training run is not configured by this module.
 */
const FAMILIA_BY_BASE: Record<string, string> = {
  'krea2-raw': 'krea2', 'krea2': 'krea2', 'krea2-turbo': 'krea2', 'krea-turbo': 'krea2', 'krea': 'krea2',
  'zimage': 'zimage', 'z-image': 'zimage', 'zimage-turbo': 'zimage', 'z-image-turbo': 'zimage',
  'flux2-klein-4b': 'flux2', 'klein-4b': 'flux2', 'klein': 'flux2', 'flux2-klein': 'flux2',
  'qwen-image-2.1': 'qwen-image-2', 'qwen-image-2': 'qwen-image-2', 'qwen2.1': 'qwen-image-2',
  'qwen-2.1': 'qwen-image-2', 'qwenimage2.1': 'qwen-image-2', 'qwen_image_2': 'qwen-image-2',
  'kontext': 'kontext', 'kontext-dev': 'kontext', 'flux-kontext': 'kontext', 'flux-kontext-dev': 'kontext',
  'flux1-kontext': 'kontext', 'flux1-kontext-dev': 'kontext', 'flux.1-kontext': 'kontext',
  'flux.1-kontext-dev': 'kontext', 'intella.flux-kontext-dev': 'kontext',
}

export function canonicalFamilia(baseModel: string): string {
  const k = (baseModel ?? '').trim().toLowerCase()
  return FAMILIA_BY_BASE[k] ?? k
}

export function resolveBasePreset(baseModel: string): AitkBasePreset {
  const key = AITK_BASE_PRESETS[baseModel] ? baseModel : PRESET_ALIASES[baseModel]
  const preset = key ? AITK_BASE_PRESETS[key] : undefined
  if (!preset) {
    throw new Error(`aitkConfig: unknown baseModel '${baseModel}' (known: ${[...Object.keys(AITK_BASE_PRESETS), ...Object.keys(PRESET_ALIASES)].join(', ')})`)
  }
  return preset
}

export interface AitkConfigParams {
  /** Run name = the Job id; output lands in `<trainingFolder>/<name>/<name>.safetensors`. */
  name: string
  /** Container-visible dataset folder (images + optional captions). */
  datasetPath: string
  triggerWord: string
  /** Base-model preset key (e.g. 'flux2-klein-4b' / 'klein-4b'). */
  baseModel: string
  steps: number
  /** Checkpoint cadence — default min(steps, 250) so a run always saves at least once. */
  saveEvery?: number
  /** Sample cadence — default = steps (one preview set at the final step, for the model card). */
  sampleEvery?: number
  /** Sample prompts (`[trigger]` is substituted) — default a small varied set for the card gallery. */
  samplePrompts?: string[]
  /** LoRA rank override (else the preset default). */
  rank?: number
  /**
   * Weights-only resume/continue: a container path to a prior LoRA's `.safetensors`. Emitted as
   * `network.pretrained_lora_path` — ai-toolkit initialises the network from it (fresh optimizer,
   * step counter starts at 0, so `steps` is purely additional). Covers both crash-recovery
   * (point at the rescued checkpoint, steps = remaining) and extend (point at a finished LoRA).
   */
  resumeFrom?: string
  /** Multi-res bucketing override (else the preset default). */
  resolution?: number[]
  /** Caption file extension — default 'txt'. */
  captionExt?: string
  /** SQLite Job db path INSIDE the container — default '/aitk/aitk_db.db'. */
  sqliteDbPath?: string
  /** Checkpoint output dir INSIDE the container — default '/aitk/output'. */
  trainingFolder?: string
}

/**
 * Default sample prompts for the end-of-run preview gallery — `[trigger]` is substituted
 * by ai-toolkit with the run's trigger word. A small varied set (portrait / full body /
 * close-up / bare trigger) so the model card shows the LoRA across a few framings.
 */
export const DEFAULT_SAMPLE_PROMPTS: string[] = [
  '[trigger], a character portrait',
  '[trigger], full body, detailed',
  '[trigger], close-up portrait, studio lighting',
  '[trigger]',
]

/**
 * Build the end-of-run sample prompts from the dataset's own captions — so the card gallery shows
 * what the LoRA actually learned, not a generic framing set. Takes the first `n` non-empty captions
 * and prefixes `[trigger], ` (ai-toolkit substitutes the trigger at sample time; the finalizer does
 * for the card). Falls back to DEFAULT_SAMPLE_PROMPTS when the dataset carries no captions.
 */
export function deriveSamplePrompts(captions: Array<string | undefined>, n = 4): string[] {
  const picked = captions.map((c) => (typeof c === 'string' ? c.trim() : '')).filter((c) => c.length > 0).slice(0, n)
  if (picked.length === 0) return DEFAULT_SAMPLE_PROMPTS
  return picked.map((c) => (/\[trigger\]/i.test(c) ? c : `[trigger], ${c}`))
}

/** Parse a `samplePrompts` aditus value (JSON array of strings) → the prompt list, or undefined. */
export function parseSamplePrompts(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  try {
    const a = JSON.parse(raw)
    return Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === 'string') ? (a as string[]) : undefined
  } catch { return undefined }
}

/** Render the ai-toolkit `ui_trainer` training yaml for a run. Deterministic. */
export function buildAitkConfig(p: AitkConfigParams): string {
  const preset = resolveBasePreset(p.baseModel)
  const steps = p.steps
  const saveEvery = p.saveEvery ?? Math.min(steps, 250)
  const sampleEvery = p.sampleEvery ?? steps         // = steps → one preview set at the end (model-card gallery)
  const samplePrompts = p.samplePrompts ?? DEFAULT_SAMPLE_PROMPTS
  const rank = p.rank ?? preset.rank
  const resolution = p.resolution ?? preset.resolution
  const captionExt = p.captionExt ?? 'txt'
  const sqliteDbPath = p.sqliteDbPath ?? '/aitk/aitk_db.db'
  const trainingFolder = p.trainingFolder ?? '/aitk/output'

  return `# ai-toolkit ${preset.arch} LoRA — generated by the crystal training modus.
# name=${p.name} trigger=${p.triggerWord} dataset=${p.datasetPath} steps=${steps}
---
job: extension
config:
  name: "${p.name}"
  process:
    - type: 'ui_trainer'
      sqlite_db_path: "${sqliteDbPath}"
      training_folder: "${trainingFolder}"
      device: cuda:0
      trigger_word: "${p.triggerWord}"
      network:
        type: "lora"
        linear: ${rank}
        linear_alpha: ${rank}${p.resumeFrom ? `\n        pretrained_lora_path: "${p.resumeFrom}"` : ''}
      save:
        dtype: float16
        save_every: ${saveEvery}
        max_step_saves_to_keep: 4
        push_to_hub: false
      datasets:
        - folder_path: "${p.datasetPath}"
          caption_ext: "${captionExt}"
          caption_dropout_rate: 0.05
          resolution: [ ${resolution.join(', ')} ]
      train:
        batch_size: 1
        steps: ${steps}
        gradient_accumulation: 1
        train_unet: true
        train_text_encoder: false
        gradient_checkpointing: true
        noise_scheduler: "flowmatch"
        timestep_type: "${preset.timestepType ?? 'weighted'}"
        optimizer: "adamw8bit"
        lr: ${preset.lr}
        optimizer_params:
          weight_decay: 1e-5
        ema_config:
          use_ema: false
          ema_decay: 0.99
        dtype: bf16
      model:
        name_or_path: "${preset.nameOrPath}"
        arch: "${preset.arch}"
        quantize: ${preset.quantize}
        quantize_te: ${preset.quantizeTe}
        low_vram: ${preset.lowVram}
        qtype: "${preset.qtype}"${preset.qtypeTe ? `\n        qtype_te: "${preset.qtypeTe}"` : ''}
        model_kwargs:
          match_target_res: false
      sample:
        sampler: "flowmatch"
        sample_every: ${sampleEvery}
        width: 1024
        height: 1024
        prompts:
${samplePrompts.map(s => `          - "${s.replace(/"/g, '\\"')}"`).join('\n')}
        neg: ""
        seed: 42
        walk_seed: true
        guidance_scale: ${preset.sampleGuidanceScale ?? 4}
        sample_steps: 25
meta:
  name: "[name]"
  version: '1.0'
`
}

/**
 * The default training-caption instruction — mirrors `ESSENTIA_QWEN3_VL_CAPTION`'s intent
 * (one dense, comma-separated caption) so the on-pod captioner and the crystal caption arm
 * speak with one voice. ai-toolkit's captioner takes a single user prompt (no system split).
 */
export const DEFAULT_CAPTION_PROMPT =
  'Describe this image in one dense, comma-separated caption — subject, attributes, style, and ' +
  'composition. No preamble, no markdown, no quotes.'

export interface AitkCaptionParams {
  /** Container-visible dataset folder — the captioner writes `<stem>.txt` next to each image. */
  datasetPath: string
  /** Qwen3-VL captioner model (HF repo) — default the 8B instruct ai-toolkit recommends. */
  model?: string
  /** The caption instruction — default `DEFAULT_CAPTION_PROMPT`. */
  captionPrompt?: string
  /** Max caption tokens — default 256 (denser than ai-toolkit's 128 default). */
  maxNewTokens?: number
  /** SQLite db path INSIDE the container — default '/aitk/aitk_db.db'. */
  sqliteDbPath?: string
}

/**
 * Render an ai-toolkit `Qwen3VLCaptioner` extension-job yaml — run BEFORE training over the
 * dataset dir to fill captions for images that lack a `.txt` sidecar. `recaption: false` makes
 * it skip images that already have one, so dataset-provided captions always win and only the
 * gaps are filled. Same `job: extension` shape as the trainer; the captioner loads Qwen3-VL via
 * transformers in-process (no extra runtime), quantized low-VRAM for the 24GB card. Deterministic.
 */
export function buildAitkCaptionConfig(p: AitkCaptionParams): string {
  const model = p.model ?? 'Qwen/Qwen3-VL-8B-Instruct'
  const prompt = (p.captionPrompt ?? DEFAULT_CAPTION_PROMPT).replace(/"/g, '\\"')
  const maxNewTokens = p.maxNewTokens ?? 256
  const sqliteDbPath = p.sqliteDbPath ?? '/aitk/aitk_db.db'

  return `# ai-toolkit Qwen3-VL captioner — generated by the crystal training modus (fills missing captions).
---
job: extension
config:
  name: "caption"
  process:
    - type: Qwen3VLCaptioner
      sqlite_db_path: "${sqliteDbPath}"
      device: cuda
      caption:
        model_name_or_path: "${model}"
        dtype: bf16
        quantize: true
        qtype: float8
        low_vram: true
        extensions: [ "jpg", "jpeg", "png", "bmp", "webp" ]
        path_to_caption: "${p.datasetPath}"
        recaption: false
        caption_extension: "txt"
        caption_prompt: "${prompt}"
        max_new_tokens: ${maxNewTokens}
meta:
  name: "[name]"
  version: '1.0'
`
}

/** What the cursor needs to materialise a generated config: write it, return the
 *  container-relative path the spawner runs (`run.py '<path>'`). */
export type AitkConfigWriter = (jobId: string, yaml: string) => Promise<string>

/**
 * Production `AitkConfigWriter`: write `<hostConfigDir>/<jobId>.yaml` and return the
 * container-relative `<containerConfigDir>/<jobId>.yaml`. The two dirs are the same
 * mounted location seen from host vs container. Untested filesystem shell.
 */
export function fsConfigWriter(hostConfigDir: string, containerConfigDir = 'config'): AitkConfigWriter {
  return async (jobId, yaml) => {
    const { writeFile, mkdir } = await import('node:fs/promises')
    const { join } = await import('node:path')
    await mkdir(hostConfigDir, { recursive: true })
    await writeFile(join(hostConfigDir, `${jobId}.yaml`), yaml, 'utf8')
    return `${containerConfigDir}/${jobId}.yaml`
  }
}

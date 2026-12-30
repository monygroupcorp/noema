import type { Fundamentum } from '../../types/fundamentum.js'

// =============================================================================
// Canonical Fundamenta — the platform's compute-substrate specs (ADR-0005).
//
// A Fundamentum is the provider-neutral environment a family of flows runs on:
// image + runtime + the shared base/support weights + a capacity hint. Essentiae
// reference one by id+versio (see seeds/essentiae.ts). The decomposition of the
// former `Essentia.runpodSpec`: the environment half lives here; each flow keeps
// its own form (workflowTemplate, seedInputKey, genFlags).
//
// contentHash is omitted — computed/set on first registration (parity with modi).
// =============================================================================

/** FLUX · ComfyUI — the FLUX.1 base stack (unet + vae + dual CLIP). */
export const FUNDAMENTUM_FLUX_COMFYUI: Fundamentum = {
  id: 'flux-comfyui',
  nomen: 'FLUX · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  // The shared base/support weights every flux flow sits on. Family ('flux') derives
  // from these weights' `Intella.familia` (the unet base carries it).
  intellae: [
    { id: 'intella.flux-schnell-fp8-scaled', role: 'unet' },
    { id: 'intella.flux-vae',                role: 'vae' },
    { id: 'intella.t5xxl-fp16',              role: 'clip' },
    { id: 'intella.clip-l',                  role: 'clip' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/** SD1.5 · ComfyUI — the self-contained Stable Diffusion 1.5 checkpoint. */
export const FUNDAMENTUM_SD15_COMFYUI: Fundamentum = {
  id: 'sd15-comfyui',
  nomen: 'SD1.5 · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.sd15-v1-5', role: 'checkpoint' },
  ],
  vramGb: 8,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/** SDXL · ComfyUI — the self-contained SDXL base checkpoint (model + CLIP + VAE in one file). */
export const FUNDAMENTUM_SDXL_COMFYUI: Fundamentum = {
  id: 'sdxl-comfyui',
  nomen: 'SDXL · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.sdxl-base-1-0', role: 'checkpoint' },
  ],
  vramGb: 12,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Chroma · ComfyUI — the Chroma DiT stack. FLUX-adjacent: the new Chroma unet sits on the SHARED
 * FLUX support weights (T5-XXL text encoder + FLUX VAE), so it reuses intella.t5xxl-fp16 +
 * intella.flux-vae rather than minting its own. Family ('chroma') derives from the unet's `familia`.
 */
export const FUNDAMENTUM_CHROMA_COMFYUI: Fundamentum = {
  id: 'chroma-comfyui',
  nomen: 'Chroma · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.chroma-unlocked-v35', role: 'unet' },
    { id: 'intella.t5xxl-fp16',          role: 'clip' },
    { id: 'intella.flux-vae',            role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * FLUX Kontext · ComfyUI — the FLUX.1 Kontext [dev] edit stack. FLUX-adjacent: the Kontext unet sits on
 * the SHARED FLUX support weights (T5-XXL + CLIP-L + FLUX VAE), so it reuses those intellae; only the
 * unet differs from `flux-comfyui`. Family ('flux') derives from the unet's `familia` (so old flux LoRAs
 * apply — the user's note that Kontext works with our existing LoRAs).
 *
 * Acceptance is DIRECTED, so it is declared rather than derived from `familia`: this stack consumes LoRAs
 * trained for `flux` AND ones trained for `kontext`, while a plain `flux` stack consumes only `flux`. The
 * declaration sits on the EXISTING `versio` deliberately — `MongoFundamentorum.register` upserts on
 * `{id, versio}`, and `ESSENTIA_KONTEXTEDIT` pins this exact versio with no fallback to latest, so a bump
 * would add a second canonical document for one fundament id and leave the declaration unreachable.
 */
export const FUNDAMENTUM_FLUX_KONTEXT_COMFYUI: Fundamentum = {
  id: 'flux-kontext-comfyui',
  nomen: 'FLUX Kontext · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.flux-kontext-dev', role: 'unet' },
    { id: 'intella.t5xxl-fp16',       role: 'clip' },
    { id: 'intella.clip-l',           role: 'clip' },
    { id: 'intella.flux-vae',         role: 'vae' },
  ],
  acceptsFamiliae: ['flux', 'kontext'],
  vramGb: 24,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Z-Image Turbo · ComfyUI — Alibaba Tongyi's 6B S3-DiT, 8-step distilled turbo. The new Z-Image unet
 * + its Qwen3-4B text encoder, reusing the SHARED FLUX VAE (intella.flux-vae). family 'zimage' (its
 * own LoRA-compat key — flux/sdxl LoRAs don't apply). LoRA-capable via the Coziness MultiLoraLoader.
 */
export const FUNDAMENTUM_ZIMAGE_TURBO_COMFYUI: Fundamentum = {
  id: 'z-image-turbo-comfyui',
  nomen: 'Z-Image Turbo · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.z-image-turbo', role: 'unet' },
    { id: 'intella.qwen3-4b',      role: 'clip' },
    { id: 'intella.flux-vae',      role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-26'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Krea 2 Turbo · ComfyUI — the 12.9B single_mmdit_large_wide DiT, 8-step distilled turbo. Carries the
 * Krea 2 Turbo unet + its Qwen3-VL-4B text encoder + the Qwen-Image VAE (none shared with the flux
 * stacks). family 'krea2' (its own LoRA-compat key). LoRA-capable via the Coziness MultiLoraLoader.
 * License: Krea 2 Community License (commercial use under $1M annual revenue).
 */
export const FUNDAMENTUM_KREA2_TURBO_COMFYUI: Fundamentum = {
  id: 'krea-turbo-comfyui',
  nomen: 'Krea 2 Turbo · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.krea-2-turbo',  role: 'unet' },
    { id: 'intella.qwen3-vl-4b',   role: 'clip' },
    { id: 'intella.qwen-image-vae', role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-26'),
  mutatum: new Date('2026-07-10'),
}

/**
 * ComfyUI base — a weightless ComfyUI substrate for pack-only flows whose custom node self-downloads
 * its own model (e.g. InspyrenetRembg pulls the transparent-background ckpt on first use). No pinned
 * intellae; the flow's template names its customNodes. Light pod.
 */
export const FUNDAMENTUM_COMFYUI_BASE: Fundamentum = {
  id: 'comfyui-base',
  nomen: 'ComfyUI base (weightless)',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [],
  vramGb: 8,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * FLUX.2 Klein · ComfyUI — the FLUX.2 Klein 9B stack (a NEW family, not FLUX.1). Distinct architecture:
 * a Qwen3-8B text encoder (CLIPLoader type 'flux2') + the FLUX.2 full-encoder VAE + the Klein 9B DiT.
 * Carries all three (none shared with the flux.1 fundamenta). family 'flux2' — flux.1 LoRAs don't apply.
 */
export const FUNDAMENTUM_FLUX2_KLEIN_COMFYUI: Fundamentum = {
  id: 'flux2-klein-comfyui',
  nomen: 'FLUX.2 Klein · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.flux2-klein-9b',          role: 'unet' },
    { id: 'intella.qwen3-8b-flux2',          role: 'clip' },
    { id: 'intella.flux2-vae-full-encoder',  role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * FLUX.2 Klein 4B · ComfyUI — the 4B DiT variant of the Klein stack (vs the 9B above). Same Qwen3-8B
 * TE + flux2 VAE; only the diffusion model is the smaller 4B fp8, which leaves a 24GB 4090 ample VRAM
 * for a LoRA. This is the LoRA-capable Klein substrate (the kleinedit4b workflow carries the Coziness
 * MultiLoraLoader stack) — the base our `stationthis` flagship custom modus forks from.
 */
export const FUNDAMENTUM_FLUX2_KLEIN_4B_COMFYUI: Fundamentum = {
  id: 'flux2-klein-4b-comfyui',
  nomen: 'FLUX.2 Klein 4B · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.flux2-klein-4b',          role: 'unet' },
    { id: 'intella.qwen3-4b-flux2',          role: 'clip' },
    { id: 'intella.flux2-vae-full-encoder',  role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-30'),
  mutatum: new Date('2026-07-10'),
}

/**
 * MOSS-Image · ComfyUI — the 5B MOSS-Image DiT stack (Apache-2.0): diffusion model + Qwen3.5-9B
 * text encoder + a small FLUX.2 VAE, all shared between the t2i and edit flows (the edit flow
 * adds its own LoRA via `Essentia.intellae`, same split as the minimax-h3 fundament above).
 *
 * `comfyRef` IS LOAD-BEARING, same caveat as every other ComfyUI fundament here: MOSS-Image's
 * loaders only exist from comfyanonymous/ComfyUI#17095 (merged 2026-10-16) and the edit LoRA's
 * `TextEncodeMOSSImageEdit` node from #17296 (merged 2026-10-22) onward. v0.46.0 is the newest
 * tagged release at the time this was added and contains both (verified by commit ancestry);
 * drop it and the pod boots healthy with no MOSS-Image nodes in it.
 *
 * READY — 900 s (15 min), against a 300 s platform default. The first real attempt on a rented
 * pod (2026-12-30) missed the 300 s default on every retry and failed `run.execution_error` /
 * "Runtime startup timed out" before any sample ran — this fundament
 * never declared `readyTimeoutMs`, so a cold pod installing ComfyUI + two custom-node PRs and
 * pulling ~13 GB across three weight files (5.4 + 7.3 + 0.25 GB, `INTELLA_MOSS_IMAGE_*`) got no
 * more room than a pod that already has everything warm. Sized off the minimax-h3 fundament's
 * same fix below (900 s against its own 56 GB pull) rather than scaled down to this fundament's
 * smaller ~13 GB, because first-boot cost here is dominated by environment setup (git clone +
 * custom-node install), not only the weight pull. Still UNVERIFIED end to end — this raises the
 * budget to a value with precedent; it does not itself prove a sample completes within it.
 */
export const FUNDAMENTUM_MOSS_IMAGE_COMFYUI: Fundamentum = {
  id: 'moss-image-comfyui',
  nomen: 'MOSS-Image · ComfyUI',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.46.0',
  intellae: [
    { id: 'intella.moss-image-sft',          role: 'unet' },
    { id: 'intella.qwen3-9b-moss-image',     role: 'clip' },
    { id: 'intella.moss-image-vae',          role: 'vae' },
  ],
  vramGb: 24,
  readyTimeoutMs: 900_000,
  canonica: true,
  natum: new Date('2026-11-21'),
  mutatum: new Date('2026-12-30'),
}

/**
 * Ming-Image 0.2 Design-Layer · ComfyUI — the 6B Ming-Image DiT stack (inclusionAI/Ant Group,
 * MIT), its own text encoder (Ling-mini 2.0) + dedicated VAE, all int8-quantized (Comfy-Org
 * defaults). Decomposes a flat design image into separate RGBA layers — one flow, three prompt-
 * driven modes (general decomposition / character-rigging parts / bbox-guided object extraction).
 *
 * `comfyRef` IS LOAD-BEARING, same caveat as every other ComfyUI fundament here: Ming-Image's
 * `TextEncodeMingImageEdit` conditioning node only exists in ComfyUI core from
 * comfyanonymous/ComfyUI#16482 (merged, with a detection follow-up in #16514) onward — present in
 * v0.37.3, reverted in v0.37.4, and stable again from v0.38.0. v0.46.0 (already pinned above for
 * Qwen-Image-2.1 and MOSS-Image) postdates that, so it is reused here rather than pinning a new ref.
 *
 * vramGb is set well above the ~26GB the three weight files occupy (6.18+19.5+0.254) because
 * activation memory for this flow scales with the REQUESTED LAYER COUNT (the model returns one
 * composite + N layers in a single batched sample) — a high layer count on a 1024px image can
 * push well past what the raw weights alone suggest.
 *
 * UNVERIFIED end-to-end, more so than its siblings: this fundament (and its workflow template,
 * ming-image-layer-v1.json) was authored from the model's HuggingFace card + ComfyUI's published
 * docs, not from an existing example workflow. Checked against a live v0.46.2 ComfyUI install's
 * /prompt endpoint on 2026-12-08: UNETLoader/CLIPLoader/VAELoader are real nodes, but the graph as
 * first authored was rejected outright — `EmptyMingImageLatent` does not exist (there is no
 * Ming-Image-specific empty-latent node at all; the template now uses the generic
 * `EmptyLatentImage`) and the image input on `TextEncodeMingImageEdit` needed the `image_1` wiring
 * its sibling *ImageEdit nodes use, not a bare `images` link. The CLIPLoader `type` was also wrong:
 * `'ming_image'` isn't in this node's type enum on this ComfyUI build (confirmed both from
 * `/object_info` and from a live submission once the file-name errors were cleared); the official
 * `image_ming_image_01_design_image_edit.json` template (Comfy-Org/workflow_templates) loads this
 * same text encoder with type `'qwen_image'`, and that value validates clean against the same live
 * install. With the empty-latent swap, the `image_1` wiring, and the `type` fix, the graph passes
 * full prompt validation — confirmed again live on 2026-12-08. None of this is a real sampling run:
 * the three weight files are genuine (sizes match HuggingFace) but aren't present on any reachable
 * ComfyUI install, and this model's own 48GB vramGb exceeds any single card this has been checked
 * against — a real pixel-in/pixel-out confirmation needs a pod sized for that, a staging concern
 * per AGENTS.md, never claimed from a hermetic run.
 */
export const FUNDAMENTUM_MING_IMAGE_LAYER_COMFYUI: Fundamentum = {
  id: 'ming-image-0-2-design-layer-comfyui',
  nomen: 'Ming-Image 0.2 Design-Layer · ComfyUI',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.46.0',
  intellae: [
    { id: 'intella.ming-image-0-2-design-layer-unet', role: 'unet' },
    { id: 'intella.ming-image-0-2-layer-text-encoder', role: 'clip' },
    { id: 'intella.ming-image-0-2-layer-vae',          role: 'vae' },
  ],
  vramGb: 48,
  canonica: true,
  natum: new Date('2026-12-07'),
  mutatum: new Date('2026-12-07'),
}

/**
 * Qwen-Image-2.1 · ComfyUI — the 7B Qwen-Image-2.1 DiT stack (Alibaba, Qwen Research License):
 * diffusion model + its own Qwen3-VL-8B text encoder + a dedicated VAE, shared between the t2i
 * and edit flows.
 *
 * `comfyRef` IS LOAD-BEARING, same caveat as every other ComfyUI fundament here: Qwen-Image-2.1's
 * `TextEncodeQwenImage21` / `QwenImage21Cache` nodes only exist from comfyanonymous/ComfyUI
 * v0.46.1 onward (verified by commit ancestry over the tagged releases); v0.46.4 is the newest
 * tagged release at the time this was added. Drop it and the pod boots healthy with no
 * Qwen-Image-2.1 nodes in it. UNVERIFIED on a real pod — no GPU run through crystal has
 * exercised this fundament yet (AGENTS.md: real gen correctness is a staging concern, never
 * claimed from a hermetic run); rth's informal 4090 runs predate this wiring and drove ComfyUI
 * directly, not these seeds.
 */
export const FUNDAMENTUM_QWEN_IMAGE_2_1_COMFYUI: Fundamentum = {
  id: 'qwen-image-2-1-comfyui',
  nomen: 'Qwen-Image-2.1 · ComfyUI',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.46.4',
  intellae: [
    { id: 'intella.qwen-image-2-1-unet',      role: 'unet' },
    { id: 'intella.qwen3vl-8b-qwen-image',    role: 'clip' },
    { id: 'intella.qwen-image-2-1-vae',       role: 'vae' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-11-29'),
  mutatum: new Date('2026-11-29'),
}

/**
 * Upscale · ComfyUI — the lightest image substrate: an ESRGAN upscaler only, no checkpoint. The
 * model-only upscale flow (UpscaleModelLoader + ImageUpscaleWithModel) needs no diffusion model, so
 * this fundament carries just the 4x-UltraSharp weight and runs on a small pod.
 */
export const FUNDAMENTUM_UPSCALE_COMFYUI: Fundamentum = {
  id: 'upscale-comfyui',
  nomen: 'Upscale · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.upscale-4x-ultrasharp', role: 'upscale_model' },
  ],
  vramGb: 6,
  canonica: true,
  natum: new Date('2025-01-01'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Qwen-VL · vLLM — the SHARED understanding substrate (ADR-0007).
 *
 * One environment (a vLLM/SGLang serving image) for the whole understanding track —
 * Qwen3-VL, MOSS-Music, ShotVL all sit on it. Unlike the image fundamenta, it pins NO
 * base weights: the three flows use DIFFERENT checkpoints, so each Essentia carries its
 * own LM in `Essentia.intellae` (the Compiler merges fundamentum.intellae ∪ essentia.intellae,
 * Compiler.ts:160). "Shared substrate, weights swapped per flow" = shared image+runtime,
 * per-flow weight — not a shared weight manifest.
 *
 * runtime 'vLLM' selects the TransformersVllmExecutor on the pod (ADR-0007 Part A).
 *
 * IMAGE: a RunPod SSH-ready base (the same `runpod/pytorch` ComfyUI uses), NOT a prebuilt
 * `vllm/vllm-openai` image. SecurePodClient bootstraps every pod over SSH; the bare vLLM serving
 * image ships no sshd, so `_waitForSshd` fails ("sshd did not become ready") — verified live
 * 2026-06-11 (3/3 attempts). The bootstrap `pip install vllm` brings vLLM onto the
 * SSH-capable base instead. (Live-iterate the CUDA/torch tag if vLLM needs a newer one.)
 */
export const FUNDAMENTUM_QWEN_VL_VLLM: Fundamentum = {
  id: 'qwen-vl-vllm',
  nomen: 'Qwen-VL · vLLM',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'vLLM',
  intellae: [],             // none shared — the LM is per-Essentia (see note above)
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-11'),
  mutatum: new Date('2026-06-11'),
}

/**
 * MOSS · SGLang — the substrate for custom-architecture audio/LM models that vLLM can't serve.
 *
 * MOSS-Music is a bespoke arch (Qwen3-8B + audio encoder) that needs `trust_remote_code`; vLLM has
 * no native impl for it, but SGLang (MOSS's own recommended serving path) loads it with
 * `--trust-remote-code` and exposes the SAME OpenAI-compatible API — so it reuses the inference
 * compile path (runtime 'sglang' → _compileInference). The bootstrap pip-installs sglang.
 */
export const FUNDAMENTUM_MOSS_SGLANG: Fundamentum = {
  id: 'moss-sglang',
  nomen: 'MOSS · SGLang',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'sglang',
  intellae: [],   // per-Essentia LM (like the vLLM substrate)
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-11'),
  mutatum: new Date('2026-06-11'),
}

/**
 * HeartMuLa · PyTorch — the python-modelcard substrate (ADR-0007 generation track). A model whose
 * inference is a cloned repo's one-shot CLI (no ComfyUI graph, no OpenAI server). runtime
 * 'python-modelcard' → the PythonModelcardExecutor (clone repo + pip install -e . + download the
 * ckpt weights + run the CLI + collect the .mp3). Carries the 3 HeartMuLa weight repos.
 */
export const FUNDAMENTUM_HEARTMULA_PYTORCH: Fundamentum = {
  id: 'heartmula-pytorch',
  nomen: 'HeartMuLa · PyTorch',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'python-modelcard',
  intellae: [
    { id: 'intella.heartmula-gen', role: 'config' },
    { id: 'intella.heartmula-3b',  role: 'generator' },
    { id: 'intella.heartcodec',    role: 'codec' },
  ],
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-12'),
  mutatum: new Date('2026-06-12'),
}

/**
 * Hunyuan3D · PyTorch — python-modelcard substrate for image→3D (shape-only). Same runtime as
 * HeartMuLa; the Essentia's `script` form drops a thin wrapper (Hunyuan3D has no CLI) that runs the
 * shape pipeline + exports a .glb. SHAPE-ONLY (~10GB, fits a 24GB pod); texture needs ~29GB + a
 * custom CUDA build (deferred). The pipeline self-downloads `tencent/Hunyuan3D-2.1` (cached via
 * HF_HOME on the model volume), so no `intellae` here.
 */
export const FUNDAMENTUM_HUNYUAN3D_PYTORCH: Fundamentum = {
  id: 'hunyuan3d-pytorch',
  nomen: 'Hunyuan3D · PyTorch',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'python-modelcard',
  intellae: [],   // self-downloads via from_pretrained
  vramGb: 12,
  canonica: true,
  natum: new Date('2026-06-12'),
  mutatum: new Date('2026-06-12'),
}

/**
 * ai-toolkit Training — the crystal-native LoRA-training substrate (runtime 'aitoolkit',
 * build #5). Drives ostris/ai-toolkit LOCALLY on our GPU (the `AitoolkitTrainingCursor`,
 * ministerium 'aitoolkit'), reading its SQLite `Job` row for status. Canonical target is
 * FLUX.2 Klein-4B (`black-forest-labs/FLUX.2-klein-base-4B`, arch `flux2_klein_4b`, TE
 * Qwen/Qwen3-4B — all Apache, ungated), which trains on a 24GB 4090 where FLUX.1's 12B OOMs.
 * ai-toolkit self-downloads the base/TE/VAE via `from_pretrained` (so no `intellae`). The
 * image is the locally-built `stationthis-klein:1` (ai-toolkit deps baked); the cursor owns
 * the `docker run` launch, so no generic `launchTemplate`.
 */
export const FUNDAMENTUM_AITOOLKIT_TRAINING: Fundamentum = {
  id: 'aitoolkit-training',
  nomen: 'ai-toolkit · Training',
  versio: '1.0.0',
  contentHash: '',
  imageId: 'stationthis-klein',
  imageVersion: '1',
  runtime: 'aitoolkit',
  intellae: [],   // ai-toolkit self-downloads klein-4b + Qwen3-4B + VAE via from_pretrained
  vramGb: 24,
  canonica: true,
  natum: new Date('2026-06-23'),
  mutatum: new Date('2026-06-23'),
}

/**
 * LTX 2.3 · ComfyUI — the LTX-2.3 22B distilled video (T2V + I2V) substrate. The all-in-one
 * transformer+VAE bundle + its separate Gemma-3-12B text encoder (LTXAVTextEncoderLoader).
 * Both T2V and I2V share this one fundament (image conditioning is a graph-level swap, not a
 * substrate difference). No LoRA path in v1 (family 'ltx' derives from the checkpoint's `familia`,
 * ready for a future LoRA). Targets a RunPod pod (32GB+), NOT the local 4090 — vramGb: 48
 * (46GB bf16 checkpoint + Gemma headroom).
 */
export const FUNDAMENTUM_LTX_COMFYUI: Fundamentum = {
  id: 'ltx-comfyui',
  nomen: 'LTX 2.3 · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.ltx-2.3-distilled', role: 'checkpoint' },
    { id: 'intella.gemma-3-12b',       role: 'text_encoder' },
  ],
  vramGb: 48,
  canonica: true,
  natum: new Date('2026-07-07'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Wan2.2 T2V · ComfyUI — the two-model MoE stack (high-noise + low-noise unets) plus the shared
 * umt5 text encoder + Wan2.1 VAE. Render-proven at 480x480x33f under --lowvram (21.5GB); house-res
 * 832x544x81 spills past that, hence vramGb:48 for the production pod.
 */
export const FUNDAMENTUM_WAN22_T2V_COMFYUI: Fundamentum = {
  id: 'wan22-t2v-comfyui',
  nomen: 'Wan2.2 T2V · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.wan22-t2v-high', role: 'unet_high' },
    { id: 'intella.wan22-t2v-low',  role: 'unet_low' },
    { id: 'intella.umt5-xxl',       role: 'text_encoder' },
    { id: 'intella.wan21-vae',      role: 'vae' },
  ],
  // Proven 21.5GB at 480x480x33f under --lowvram; house-res 832x544x81 will spill past that.
  vramGb: 48,
  canonica: true,
  natum: new Date('2026-07-07'),
  mutatum: new Date('2026-07-10'),
}

/**
 * Wan2.2 I2V · ComfyUI — same two-model MoE shape as T2V, but the low-VRAM latent is seeded via
 * `WanImageToVideo` from a `LoadImage` start frame instead of an empty latent.
 */
export const FUNDAMENTUM_WAN22_I2V_COMFYUI: Fundamentum = {
  id: 'wan22-i2v-comfyui',
  nomen: 'Wan2.2 I2V · ComfyUI',
  versio: '1.1.0',
  contentHash: '',
  imageId: 'runpod/pytorch',
  imageVersion: '2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04',
  runtime: 'ComfyUI',
  comfyRef: 'v0.26.0',
  intellae: [
    { id: 'intella.wan22-i2v-high', role: 'unet_high' },
    { id: 'intella.wan22-i2v-low',  role: 'unet_low' },
    { id: 'intella.umt5-xxl',       role: 'text_encoder' },
    { id: 'intella.wan21-vae',      role: 'vae' },
  ],
  // Proven 21.5GB at 480x480x33f under --lowvram; house-res 832x544x81 will spill past that.
  vramGb: 48,
  canonica: true,
  natum: new Date('2026-07-07'),
  mutatum: new Date('2026-07-10'),
}

/**
 * MiniMax H3 · ComfyUI — the video+audio substrate shared by t2v, fl2v and ref2v (noema-372).
 *
 * WHY A DIFFERENT BASE IMAGE than every other ComfyUI fundament. H3 needs ComfyUI >= 0.30.0
 * (native support merged 2026-08-03) and is acutely torch-sensitive: the rig measured a ~2x
 * throughput swing traced purely to the bundled PyTorch build. `runpod/pytorch:2.4.0-cu124`,
 * which the flux/sd/wan fundamenta ride, is far too old. This pins the exact base the
 * head-to-head was measured on (57.5 s/shot warm, 24.0 GB peak VRAM, 77 GB peak host RAM).
 *
 * `comfyRef` IS LOAD-BEARING. `SecurePodClient`'s DEFAULT_COMFYUI_REF is v0.26.0 — under
 * 0.30.0. If this field is ever dropped, the pod boots healthy with no H3 nodes in it and the
 * failure looks like a bad graph rather than a bad substrate.
 *
 * `install` covers what that base needs and the stock bootstrap does not do on its own:
 * PEP 668 makes the 2.13 image's Python externally-managed, so a bare `pip install` refuses;
 * and comfy-kitchen supplies the int8 convrot kernels the pruned checkpoints are built on.
 *
 * WEIGHT SPLIT. Only the SHARED weights live here — text encoder + both VAEs, ~32 GB. Each
 * flow adds its own DiT + baked turbo LoRA via `Essentia.intellae`. Co-host key is fundament-id
 * equality, so all three flows land on one pod and pull the 26 GB encoder ONCE.
 *
 * vramGb is 48, not the 24.0 GB measured: that measurement is the peak on a 24 GB card, i.e.
 * the ceiling with nothing to spare, so it is a bad capacity floor for pod selection.
 */
export const FUNDAMENTUM_MINIMAX_H3_COMFYUI: Fundamentum = {
  id: 'minimax-h3-comfyui',
  nomen: 'MiniMax H3 · ComfyUI',
  versio: '1.0.0',
  contentHash: '',
  // A RUNPOD-NATIVE image, not the `pytorch/pytorch` one the rig's Dockerfile builds FROM.
  // The rig runs that image under local docker, where nothing needs SSH; the platform
  // provisions a REMOTE pod and `_waitForSshd` has to reach an sshd inside it, which the stock
  // Docker Hub pytorch image does not ship. That is why every other ComfyUI fundament rides a
  // runpod/* image, and it is the difference that makes this substrate provisionable.
  // Same stack the head-to-head measured on: CUDA 13.0, torch 2.13.0.
  imageId: 'runpod/pytorch',
  imageVersion: '1.2.0-rc.162-cu1300-torch2130-ubuntu2404',
  runtime: 'ComfyUI',
  // Recovered from the rig image that produced the measurements above:
  // `comfyui_version.py` reports 0.33.0 at commit dcbcf8c (2026-09-01). Pinned to the TAG
  // because the bootstrap clones with `--branch`, which takes tags and branches but not a
  // SHA — so if dcbcf8c sits between tags this is the nearest reproducible ref, a
  // deliberate hair's-breadth away from the exact bytes benchmarked.
  comfyRef: 'v0.33.0',
  install: [
    // Each bootstrap command runs in its OWN shell, so `export` would not survive to the
    // bootstrap's `pip install -r requirements.txt`. Write pip's real config instead.
    'pip config set global.break-system-packages true',
    // The rig image carries comfy-kitchen 0.2.31. Whether that arrived via ComfyUI's own
    // requirements.txt or via the rig Dockerfile's explicit install is not distinguishable
    // from the built image, so this stays: it is idempotent if requirements.txt already
    // pulls it, and load-bearing if it does not — the int8 convrot kernels the pruned
    // checkpoints are built on come from this package.
    'pip install --no-cache-dir comfy-kitchen',
  ],
  intellae: [
    { id: 'intella.qwen3vl-32b-minimax-h3-int8', role: 'clip' },
    { id: 'intella.minimax-h3-video-vae',        role: 'vae' },
    { id: 'intella.minimax-h3-audio-vae',        role: 'audio_vae' },
  ],
  vramGb: 48,

  // ── Timeout budgets (noema-392) ────────────────────────────────────────────
  // Both are DECLARED because both platform defaults were fitted to image flows and this is the
  // first substrate that does not fit them. The numbers below are derived from the only two H3
  // runs there are, not chosen for roundness.
  //
  // JOB — 2400 s (40 min), against a 900 s platform default.
  //   Measured: t2v (the first successful t2v run) executed in 768 s of the 900 s budget — 85%, which is luck
  //   rather than headroom. fl2v (the first fl2v run) blew through it at executionMs 898405; how far
  //   past is unknown, because the timeout is the only thing that reported.
  //   Composition: t2v's own pretium note puts the sample at ~57 s, so ~700 s of that 768 is
  //   MODEL LOAD — 48 GB of weights pushed through a 24 GB card with offloading. t2v and fl2v
  //   load the IDENTICAL five weights (same fl2va DiT, same encoder, same VAEs); fl2v adds one
  //   first-frame encode. So the ≥130 s that separates them is not extra work, it is variance in
  //   the load itself — pod-to-pod disk and PCIe throughput. Two runs cannot bound that tail.
  //   Sizing: 3× the one measured success (768 × 3 = 2304 → 2400). Concretely it survives a
  //   model load that doubles to ~1400 s and still leaves ~1000 s for the sample — an order of
  //   magnitude more than the ~57 s observed, which is the margin ref2v needs, carrying the same
  //   load plus two media conditioners.
  //   Bounded above by two things this must not break: Crystal's SSE deadline (45 min, so the
  //   POD is the side that times out and reports) and the actum's `expirat`
  //   (PROVISION_BUDGET_MS 45 min + maxJobSeconds 30 min = 75 min, against a worst case here of
  //   226 s provision + 713 s download + 2400 s job ≈ 56 min).
  //
  // READY — 900 s (15 min), against a 300 s platform default.
  //   Measured: this same pod reached ready in ~26 s on one run and missed 300 s on the next
  //   (that run's first attempt), which cost a whole second pod and a repeat 56 GB weight pull.
  //   Variance again, not a reliably slow substrate — what happens inside the window is
  //   comfy-kitchen's CUDA backend enumeration plus comfy-aimdo, neither of which a flux pod
  //   loads at all. Same 3× discipline as the job budget, over a default that is itself ~11× the
  //   good boot. A genuinely dead H3 pod is now caught in 15 min instead of 5; that is the price
  //   of not paying for a second pod on a slow one.
  readyTimeoutMs: 900_000,
  jobTimeoutMs: 2_400_000,

  canonica: true,
  natum: new Date('2026-09-01'),
  mutatum: new Date('2026-09-02'),
}

/** All canonical fundamenta — seeded on boot (parity with CANONICAL_ESSENTIAE). */
export const CANONICAL_FUNDAMENTA: Fundamentum[] = [
  FUNDAMENTUM_FLUX_COMFYUI,
  FUNDAMENTUM_SD15_COMFYUI,
  FUNDAMENTUM_SDXL_COMFYUI,
  FUNDAMENTUM_CHROMA_COMFYUI,
  FUNDAMENTUM_FLUX_KONTEXT_COMFYUI,
  // FUNDAMENTUM_FLUX2_KLEIN_COMFYUI is NOT offered: its unet (intella.flux2-klein-9b) is gated on
  // HuggingFace and no pod can fetch it. Restored together with ESSENTIA_KLEINEDIT once mirrored.
  FUNDAMENTUM_FLUX2_KLEIN_4B_COMFYUI,
  FUNDAMENTUM_ZIMAGE_TURBO_COMFYUI,
  FUNDAMENTUM_KREA2_TURBO_COMFYUI,
  FUNDAMENTUM_MOSS_IMAGE_COMFYUI,
  FUNDAMENTUM_MING_IMAGE_LAYER_COMFYUI,
  FUNDAMENTUM_QWEN_IMAGE_2_1_COMFYUI,
  FUNDAMENTUM_COMFYUI_BASE,
  FUNDAMENTUM_UPSCALE_COMFYUI,
  FUNDAMENTUM_QWEN_VL_VLLM,
  FUNDAMENTUM_MOSS_SGLANG,
  FUNDAMENTUM_HEARTMULA_PYTORCH,
  FUNDAMENTUM_HUNYUAN3D_PYTORCH,
  FUNDAMENTUM_AITOOLKIT_TRAINING,
  FUNDAMENTUM_LTX_COMFYUI,
  FUNDAMENTUM_WAN22_T2V_COMFYUI,
  FUNDAMENTUM_WAN22_I2V_COMFYUI,
  FUNDAMENTUM_MINIMAX_H3_COMFYUI,
]

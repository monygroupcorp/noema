#!/usr/bin/env -S npx tsx
// =============================================================================
// Fix LoRA `dest` values that double-nest under models/models/... (noema
// user-request-failures-20261219)
// =============================================================================
//
// `dest` is relative to comfyrunner.py's own `COMFYUI_DIR/models/` root —
// `_model_path()` in that script already joins `models/` onto this value
// (`os.path.join(COMFYUI_DIR, "models", dest)`). `defaultDestFor` in
// `src/migrations/loras/legacyToIntella.ts` (run via
// `scripts/migrate-loras-chunk.ts`) built `dest` with a leading `models/`
// anyway, so every LoRA it migrated downloads to
// `COMFYUI_DIR/models/models/loras/<file>` — a path ComfyUI's `folder_paths`
// scanner never looks at. Every genus besides `lora` was seeded without this
// prefix and resolves fine; a minority of `lora` records (53 of 300, probably
// hand-seeded or migrated before this bug) are also already correct.
//
// Found live: a user's `/make` request repeatedly failed "Unable to find lora
// with name 'animalcrossingflux'" / "'chudbudflux'" on 2026-12-19 — both
// records' `dest` had the double-nested prefix, and a warm-pod retry that
// REUSED the already-downloaded (but invisible) file still failed the same
// way, ruling out the pod runner's built-in "fresh download, rescan racing"
// retry as the explanation.
//
// This migration strips a leading `models/` from every `genus:'lora'`
// record's `dest` (and any `artifacts[].dest`, same bug surface). Idempotent:
// a record already correct does not match the selector, so re-running is a
// no-op.
//
// SAFETY: same `--db`/`--prod`/`--dry-run` gate as every migration in this
// directory — see `_dbTarget.ts`.
//
// Run (READ, prod):  ./scripts/run-with-env.sh npx tsx scripts/migrations/2026_12_fix_lora_dest_double_nesting.ts --db noemaplane --prod --dry-run
// Run (WRITE, prod): ./scripts/run-with-env.sh npx tsx scripts/migrations/2026_12_fix_lora_dest_double_nesting.ts --db noemaplane --prod

import { MongoClient } from 'mongodb'
import { resolveDbTarget } from './_dbTarget.js'

const TAG = '[fix-lora-dest-double-nesting]'

/** Strip exactly one leading `models/` segment. Pure — exported for a transform test. */
export function stripDoubleModelsPrefix(dest: string): string {
  return dest.startsWith('models/') ? dest.slice('models/'.length) : dest
}

async function main(): Promise<void> {
  const uri = process.env.MONGO_PASS ?? process.env.MONGODB_URI ?? 'mongodb://localhost:27017'
  const { db: dbName, dryRun: DRY_RUN } = resolveDbTarget(process.argv, TAG)
  const client = await MongoClient.connect(uri)
  try {
    const col = client.db(dbName).collection('intellae')

    const candidates = await col
      .find({ genus: 'lora', dest: /^models\// })
      .project({ id: 1, slug: 1, dest: 1 })
      .toArray()

    console.log(`${TAG} --- lora records with a double-nested dest (${candidates.length})${DRY_RUN ? ' [dry-run, no writes]' : ''}`)
    for (const r of candidates) {
      const from = r.dest as string
      const to = stripDoubleModelsPrefix(from)
      console.log(`${TAG}   ${r.id} (${r.slug}): ${from} -> ${to}`)
      if (!DRY_RUN) {
        await col.updateOne({ _id: r._id }, { $set: { dest: to } })
      }
    }

    // Satellite artifacts (sidecars) carry the same `dest` shape and the same bug surface.
    const artifactCandidates = await col
      .find({ genus: 'lora', 'artifacts.dest': /^models\// })
      .project({ id: 1, artifacts: 1 })
      .toArray()

    console.log(`${TAG} --- lora records with a double-nested artifact dest (${artifactCandidates.length})${DRY_RUN ? ' [dry-run, no writes]' : ''}`)
    for (const r of artifactCandidates) {
      const artifacts = (r.artifacts as Array<{ role: string; uri: string; dest: string; sizeGb?: number }>) ?? []
      const fixed = artifacts.map(a => ({ ...a, dest: stripDoubleModelsPrefix(a.dest) }))
      for (const [i, a] of artifacts.entries()) {
        if (a.dest !== fixed[i].dest) console.log(`${TAG}   ${r.id} artifacts[${i}]: ${a.dest} -> ${fixed[i].dest}`)
      }
      if (!DRY_RUN) {
        await col.updateOne({ _id: r._id }, { $set: { artifacts: fixed } })
      }
    }

    const alreadyCorrect = await col.countDocuments({ genus: 'lora', dest: { $not: /^models\// } })

    console.log(
      `${TAG} done — fixed=${candidates.length} fixed-artifacts=${artifactCandidates.length} ` +
      `already-correct=${alreadyCorrect}${DRY_RUN ? ' [dry-run, no writes]' : ''}`,
    )
  } finally {
    await client.close()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => { console.error(`${TAG} failed:`, err); process.exit(1) })
}

// =============================================================================
// spike-cudnn-verify — LIVE GPU spike: does the remote trainer arm clear step 0?
// =============================================================================
//
// training-dies-at-step-zero-on-cudnn clause 1: the original failing run bootstrapped clean then
// died at training step 0 with CUDNN_STATUS_NOT_INITIALIZED. PR #718 (84fa658b) diagnosed it — the
// bootstrap's `--no-deps` torch reinstall never restored the CUDA runtime wheels (cuDNN,
// cuBLAS, ...) torch declares as its own deps, which ai-toolkit's unpinned pip install had
// displaced — and pinned+reinstalled them alongside the torch trio.
//
// This drives the SAME production path (RemoteAitkLauncher → SecurePodClient.launchTrainingPod,
// the real bootstrap recipe, the real pod image) with a minimal 2-image/2-step job, then SSHes
// back into the pod itself (no public webhook receiver needed — aitktrainer.py's status/webhook
// posts are fire-and-forget) to tail the run log until it clears step 0 or dies the same way.
// Terminates the pod as soon as the question is answered, win or lose.
//
// SINKS ARE REAL: RunPod (a real pod, billed). No R2 write, no Mongo write, no webhook needed to
// answer the question — this never lets the job run to completion.
//
// Run:
//   node --env-file=<path-to-.env> --import tsx scripts/spike-cudnn-verify.ts
// =============================================================================

import { RemoteAitkLauncher, securePodTrainingProvisioner, DEFAULT_AITK_IMAGE } from '../src/crystal/RemoteAitkLauncher.js'
import { SecurePodClient, makeSecurePodSshFactory } from '../src/crystal/SecurePodClient.js'
import { terminatePod } from '../src/crystal/terminatePod.js'
import { runpodFetch, runpodPodUrl, directSshOf, type RunPodPod } from '../src/crystal/runpodRest.js'
import type { DatasetManifest, DatasetResolver } from '../src/crystal/datasetManifest.js'

function req(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`missing env ${name}`)
  return v
}

const JOB = `cudnnverify-${Date.now()}`
const STEPS = 2

async function waitForSsh(apiKey: string, podId: string, timeoutMs = 10 * 60 * 1000): Promise<{ host: string; port: number }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await runpodFetch(fetch, runpodPodUrl(podId), { headers: { Authorization: `Bearer ${apiKey}` } }, 10_000)
    if (res.ok) {
      const data = (await res.json()) as RunPodPod
      const ssh = directSshOf(data)
      console.log(`[poll] status=${data.status} host=${ssh.host ?? '<none>'} port=${ssh.port ?? '<none>'}`)
      if (data.status === 'RUNNING' && ssh.host && ssh.port) return { host: ssh.host, port: ssh.port }
    } else {
      console.log(`[poll] status read failed: ${res.status}`)
    }
    await new Promise((r) => setTimeout(r, 8000))
  }
  throw new Error(`pod ${podId} never became SSH-ready within ${timeoutMs}ms`)
}

async function main(): Promise<void> {
  const apiKey = req('RUNPOD_API_KEY')
  const sshKeyPath = req('RUNPOD_SSH_KEY_PATH')

  const r2 = {
    endpoint: `https://${req('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    accessKeyId: req('R2_ACCESS_KEY_ID'),
    secretAccessKey: req('R2_SECRET_ACCESS_KEY'),
    bucket: req('R2_BUCKET_NAME'),
    publicUrl: process.env.R2_PUBLIC_URL,
  }

  // Two tiny public test images, captioned inline — no corpus/Mongo lookup needed.
  const manifestResolver: DatasetResolver = {
    async resolve(): Promise<DatasetManifest> {
      return [
        { url: 'https://picsum.photos/640/640?random=1', caption: 'cudnnverify, a photo' },
        { url: 'https://picsum.photos/640/640?random=2', caption: 'cudnnverify, a photo' },
      ]
    },
  }

  const securePod = new SecurePodClient(
    { apiKey, sshKeyPath, containerDiskGb: 60 },
    makeSecurePodSshFactory(sshKeyPath),
  )

  const launcher = new RemoteAitkLauncher({
    provisioner: securePodTrainingProvisioner(securePod),
    resolver: manifestResolver,
    r2,
    // Fire-and-forget sinks (aitktrainer.py never lets a post here fail the run) — we read the
    // pod's own run log over SSH instead, so these never need to be reachable.
    statusUrl: '',
    webhookUrl: 'http://127.0.0.1:1/unreachable',
  })

  let podId: string | undefined
  console.log(`[spike] launching ${JOB} (${STEPS} steps) on ${DEFAULT_AITK_IMAGE}`)
  await launcher.launch({
    actumId: JOB,
    jobId: JOB,
    dataset: 'inline',
    baseModel: 'flux2-klein-4b',
    triggerWord: 'cudnnverify',
    steps: STEPS,
    autocaption: false,
    onPodId: async (id) => { podId = id; console.log(`[spike] pod id ${id}`) },
  })
  if (!podId) throw new Error('launch never reported a pod id')

  try {
    console.log('[spike] waiting for the pod to be SSH-reachable (the launcher is bootstrapping it in the background)...')
    const { host, port } = await waitForSsh(apiKey, podId)
    const ssh = makeSecurePodSshFactory(sshKeyPath)({ host, port, user: 'root' })

    // Read the Job row's step directly — the SAME column aitktrainer.py polls — via python3,
    // which is guaranteed present (aitktrainer.py itself needs it). Robust to the db/table not
    // existing yet (bootstrap/dataset-stage still running).
    const readStep = `python3 -c "import sqlite3
try:
    c = sqlite3.connect('/aitk/aitk_db.db')
    print(c.execute('select status, step, info from Job').fetchall())
except Exception as e:
    print('(db not ready:', e, ')')
"`

    const deadline = Date.now() + 50 * 60 * 1000
    let verdict: 'cleared-step-0' | 'cudnn-error' | 'other-error' | 'timeout' = 'timeout'
    while (Date.now() < deadline) {
      let bootLog = ''
      let jobRow = ''
      try {
        // aitktrainer.py's nohup redirect names the log after the uploaded script
        // (SecurePodClient._bootstrapDetached: `/tmp/${scriptName}.log`), not `trainer.log`.
        bootLog = (await ssh.exec('cat /tmp/aitktrainer.py.log 2>/dev/null || true', { timeout: 15_000 })) ?? ''
        jobRow = (await ssh.exec(readStep, { timeout: 15_000 })) ?? ''
      } catch (e) {
        console.log(`[poll] ssh exec failed (retrying): ${(e as Error).message}`)
        await new Promise((r) => setTimeout(r, 15_000))
        continue
      }
      console.log(`[poll] job row: ${jobRow.trim()}`)
      if (/CUDNN_STATUS_NOT_INITIALIZED|cudnn error/i.test(bootLog) || /CUDNN_STATUS_NOT_INITIALIZED|cudnn error/i.test(jobRow)) {
        verdict = 'cudnn-error'; break
      }
      const m = jobRow.match(/\('?(\w+)'?,\s*(\d+),/)
      if (m) {
        const [, status, stepStr] = m
        const step = Number(stepStr)
        if (step >= 1) { verdict = 'cleared-step-0'; break }
        if (status === 'error' || status === 'stopped') { verdict = 'other-error'; break }
      }
      if (/\bFAILED:/.test(bootLog)) {
        console.log(`[poll] aitktrainer.py.log tail:\n${bootLog.split('\n').slice(-25).join('\n')}`)
        verdict = /cudnn/i.test(bootLog) ? 'cudnn-error' : 'other-error'
        break
      }
      await new Promise((r) => setTimeout(r, 20_000))
    }
    await ssh.close().catch(() => {})
    console.log(`[spike] VERDICT: ${verdict}`)
    if (verdict !== 'cleared-step-0') process.exitCode = 1
  } finally {
    console.log(`[spike] terminating pod ${podId}`)
    await terminatePod(apiKey, podId)
  }
}

main().catch((e) => { console.error('[spike] FAILED', e); process.exitCode = 1 })

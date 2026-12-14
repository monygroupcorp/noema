import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// 2026-11: deploy.sh used to decrypt a keystore-held Ethereum private key at deploy time and
// hand it to the app container as a plain env var (ETHEREUM_SIGNER_PRIVATE_KEY) for the
// container's whole running lifetime — readable via `docker inspect`, /proc/<pid>/environ on
// the host, or any future RCE. PR #682 removed it because nothing in src/ consumed it at the
// time. docs/spec/publishing.md §10 now records the standing requirement for build-order #6
// (the real on-chain minter, not yet built): the agent EOA's key must reach the app only
// through a process boundary — a local signer service over a unix socket, or a KMS-backed
// signer — never again as a raw container env var.
//
// That requirement has no running feature to attach a test to yet (no code constructs a
// signer). What a test CAN hold today is the two ways the old mistake could silently come
// back before #6 lands: a private key reappearing in how the container is started, or a
// Wallet/Signer built straight off an env var instead of through a boundary.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

// No `g` flag: each call below tests a single short name, and a global flag here would make
// `.test()` stateful across calls (skipping every other match via `lastIndex`).
const KEY_ENV_PATTERN = /^[A-Z][A-Z0-9_]*(PRIVATE_KEY|SIGNER_KEY)$/

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

test('deploy.sh never hands the app container a private-key-shaped env var', () => {
  const script = readFileSync(join(ROOT, 'deploy.sh'), 'utf8')
  const dockerRun = script.split(/\ndocker run\b|\nrun_logged[^\n]*docker run\b/).slice(1).join('\n')
  const names = [...dockerRun.matchAll(/--env\s+([A-Za-z0-9_]+)=/g)].map(m => m[1])
  const offenders = names.filter(n => KEY_ENV_PATTERN.test(n))
  assert.deepEqual(
    offenders, [],
    `deploy.sh's docker run sets ${offenders.join(', ')} on the app container — a private-key-shaped ` +
      'env var. The agent signer must reach the app through a process boundary (a local signer ' +
      'service over a unix socket, or a KMS-backed signer), never a raw env var (docs/spec/' +
      'publishing.md §10, build-order #6).'
  )
})

test('docker-compose.prod.yml never declares a private-key-shaped env var for the app service', () => {
  const compose = readFileSync(join(ROOT, 'docker-compose.prod.yml'), 'utf8')
  const names = [...compose.matchAll(/^\s*-?\s*([A-Za-z0-9_]+)=/gm)].map(m => m[1])
  const offenders = names.filter(n => KEY_ENV_PATTERN.test(n))
  assert.deepEqual(
    offenders, [],
    `docker-compose.prod.yml declares ${offenders.join(', ')} — a private-key-shaped env var. ` +
      'Same rule as deploy.sh: the signer must sit behind a process boundary, not in the compose file.'
  )
})

test('.env-example never recommends a private-key-shaped env var for the Ethereum signer', () => {
  const example = readFileSync(join(ROOT, '.env-example'), 'utf8')
  const offenders = [...example.matchAll(/^#?\s*([A-Za-z0-9_]+)=/gm)]
    .map(m => m[1])
    .filter(n => /ETHEREUM|SIGNER/.test(n) && KEY_ENV_PATTERN.test(n))
  assert.deepEqual(
    offenders, [],
    `.env-example recommends ${offenders.join(', ')} — operators copy this file, so recommending ` +
      'a raw signer key here reopens the exact hazard PR #682 closed.'
  )
})

test('no source file builds an ethers Wallet/Signer straight off an env var', () => {
  const srcDir = join(ROOT, 'src')
  const offenders: string[] = []
  for (const file of walk(srcDir)) {
    if (!file.endsWith('.ts')) continue
    const code = readFileSync(file, 'utf8')
    // `new Wallet(`, `new ethers.Wallet(`, or `Wallet.fromPhrase(` fed by `process.env` —
    // the exact shape of a raw-key-to-signer wiring that build-order #6 must not take.
    if (/\b(?:ethers\.)?Wallet\s*\.?\s*(?:fromPhrase)?\s*\(\s*[^)]*process\.env/.test(code)) {
      offenders.push(file.slice(ROOT.length + 1))
    }
  }
  assert.deepEqual(
    offenders, [],
    `${offenders.join(', ')} constructs an ethers Wallet/Signer directly from an env var. ` +
      'Route it through a process boundary instead (docs/spec/publishing.md §10, build-order #6) ' +
      '— a local signer service over a unix socket, or a KMS-backed signer.'
  )
})

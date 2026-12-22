#!/bin/bash
set -euo pipefail

# ------------------------------------------------------------------
# release-and-deploy.sh — ship main to noema.art in one run.
#
# Wraps the three manual steps a seat would otherwise copy out of
# docs/ops/production-deploy.md and docs/ops/staging-deploy.md by hand:
#   1. release:    merge the pending release-please PR (tags main, fires the image build)
#   2. staging:    deploy the new image to staging.noema.art first, confirm it's healthy
#   3. production: blue-green swap on the droplet (deploy.sh), then confirm noema.art
#                  is actually serving the new version
#
# deploy.sh already keeps the outgoing image tagged `:previous` and never removes the old
# container until the new one passes its own health check, so rollback stays available
# without anything extra here: `ssh noema './deploy.sh previous'`.
#
# Usage:
#   ./scripts/ops/release-and-deploy.sh            # full run
#   ./scripts/ops/release-and-deploy.sh --dry-run   # print the steps and check
#                                                    # preconditions; no git/gh/ssh/network call
# ------------------------------------------------------------------

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

DEPLOY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${DEPLOY_ROOT}"

SSH_HOST="noema"
STAGING_HEALTH_URL="https://staging.noema.art/api/health"
PROD_HEALTH_URL="https://noema.art/api/health"
RELEASE_WORKFLOW="release-please.yml"
STAGING_WORKFLOW="staging.yml"

log() { echo "[release-and-deploy] $1"; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }
}

require_file() {
  [[ -f "$1" ]] || { echo "Missing required file: $1" >&2; exit 1; }
}

for cmd in gh git curl ssh python3; do
  require_cmd "${cmd}"
done
for f in deploy.sh deploy-staging.sh .release-please-manifest.json; do
  require_file "${f}"
done

manifest_version() {
  python3 -c "import json; print(json.load(open('.release-please-manifest.json'))['.'])"
}

wait_for_workflow() {
  local workflow="$1" branch="${2:-main}"
  local max_wait=1800 poll=15 elapsed=0 run_json status conclusion
  log "Waiting for ${workflow} on ${branch} to finish..."
  while (( elapsed < max_wait )); do
    run_json=$(gh run list --branch "${branch}" --workflow "${workflow}" --limit 1 --json status,conclusion)
    status=$(printf '%s' "${run_json}" | python3 -c "import json,sys; d=json.loads(sys.stdin.read()); print(d[0]['status'] if d else '')")
    if [[ "${status}" == "completed" ]]; then
      conclusion=$(printf '%s' "${run_json}" | python3 -c "import json,sys; print(json.loads(sys.stdin.read())[0]['conclusion'])")
      [[ "${conclusion}" == "success" ]] && { log "${workflow} succeeded."; return 0; }
      log "${workflow} finished with conclusion=${conclusion}."
      return 1
    fi
    sleep "${poll}"
    elapsed=$((elapsed + poll))
  done
  log "Timed out waiting for ${workflow}."
  return 1
}

health_check() {
  local url="$1" tries="${2:-10}" delay="${3:-5}"
  while (( tries > 0 )); do
    curl -sS -f -m 10 "${url}" >/dev/null 2>&1 && return 0
    tries=$((tries - 1))
    sleep "${delay}"
  done
  return 1
}

if [[ "${DRY_RUN}" == "1" ]]; then
  log "DRY RUN — preconditions ok (tools and scripts present). Steps that would run:"
  log "  1. release:    merge the open release-please PR via gh ; wait for ${RELEASE_WORKFLOW}"
  log "  2. staging:    wait for ${STAGING_WORKFLOW} ; ssh ${SSH_HOST} ./deploy-staging.sh ; curl ${STAGING_HEALTH_URL}"
  log "  3. production: ssh ${SSH_HOST} ./deploy.sh <version> ; curl ${PROD_HEALTH_URL} and confirm the version matches"
  log "No git, gh, ssh or network call made."
  exit 0
fi

# ------------------------------------------------------------------
# 1. Release: merge the pending release-please PR. That tags main and fires
#    release-please.yml's build-and-push job for the version/major/latest tags.
#
# Merges the PR directly with gh rather than shelling out to release.sh --merge: that
# script also pushes the *current* branch first, and prompts interactively (blocking
# forever in an unattended run) whenever the current branch isn't literally named
# "main" — the normal case for a seat running this from its own worktree. Nothing needs
# pushing here: release-please already opens the PR off whatever is on origin/main.
# ------------------------------------------------------------------
log "Step 1/3: release"
REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
PR_JSON="$(gh pr list --repo "${REPO}" --state open --search "release-please" --json number --limit 1)"
PR_NUMBER="$(printf '%s' "${PR_JSON}" | python3 -c "import json,sys; d=json.loads(sys.stdin.read()); print(d[0]['number'] if d else '')")"
if [[ -z "${PR_NUMBER}" ]]; then
  log "No open release-please PR found — main may already be fully released."
  exit 1
fi
log "Merging release-please PR #${PR_NUMBER}..."
gh pr merge "${PR_NUMBER}" --repo "${REPO}" --merge --delete-branch
wait_for_workflow "${RELEASE_WORKFLOW}" main || { log "Release image build failed."; exit 1; }
VERSION="$(manifest_version)"
log "Released ${VERSION}."

# ------------------------------------------------------------------
# 2. Staging: deploy the freshly built image and confirm health before touching production.
# ------------------------------------------------------------------
log "Step 2/3: staging"
wait_for_workflow "${STAGING_WORKFLOW}" main || { log "Staging image build failed."; exit 1; }
ssh "${SSH_HOST}" './deploy-staging.sh'
if ! health_check "${STAGING_HEALTH_URL}" 10 5; then
  log "Staging health check failed; aborting before touching production."
  exit 1
fi
log "Staging healthy."

# ------------------------------------------------------------------
# 3. Production: blue-green swap (deploy.sh keeps the outgoing image tagged :previous and
#    never removes the old container until the new one passes its own health check).
# ------------------------------------------------------------------
log "Step 3/3: production (${VERSION})"
ssh "${SSH_HOST}" "./deploy.sh ${VERSION}"

if ! health_check "${PROD_HEALTH_URL}" 10 5; then
  log "Production health check failed after deploy."
  exit 1
fi
REPORTED="$(curl -sS "${PROD_HEALTH_URL}" | python3 -c "import json,sys; print(json.load(sys.stdin).get('v',''))")"
if [[ "${REPORTED}" != "${VERSION}" ]]; then
  log "Production reports v=${REPORTED}, expected ${VERSION}."
  exit 1
fi

log "Production serving ${VERSION}. Rollback: ssh ${SSH_HOST} './deploy.sh previous'"
log "Done."

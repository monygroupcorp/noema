#!/bin/bash
###############################################################################
# run-fake.sh — local dev with SIMULATED pods (no GPU, no cost).
#
# Runs the Crystal bot with DEV_FAKE_POD: every /make simulates the full pod
# lifecycle (provisioning → bulletin → download → delivery) and returns a sample
# image — instantly and for $0. Telegram runs in long-polling mode (no tunnel).
#
# Setup: create scripts/../.env.fake (gitignored) with a TEST bot + DB:
#     BOT_TOKEN=<a throwaway test bot token, NOT the prod bot>
#     MONGODB_URI=<local or a scratch test DB>
# Then: ./scripts/run-fake.sh
#
# It deliberately does NOT load the prod .env, and unsets WEBHOOK_URL /
# TELEGRAM_WEBHOOK_URL so the fake webhook hits localhost and Telegram polls.
###############################################################################
set -euo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Safe line-by-line parser — raw `source` mangles values like a Mongo SRV URI
# (the `&` in ?retryWrites=true&w=majority is read as a shell background operator).
if [ -f .env.fake ]; then
  while IFS='=' read -r key value; do
    key="$(echo "$key" | xargs)"
    value="$(echo "$value" | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/")"
    [[ -z "$key" || "$key" =~ ^# ]] && continue
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [ -z "${!key+x}" ] && export "$key"="$value"   # inline env wins over file
  done < <(grep -v '^\s*#' .env.fake | grep '=')
fi

: "${BOT_TOKEN:?set BOT_TOKEN (use a TEST bot, not prod) in .env.fake}"
: "${MONGODB_URI:?set MONGODB_URI (local or scratch DB) in .env.fake}"

export DEV_FAKE_POD=1            # simulate pods — no real GPU, no cost
export DEV_FAKE_STEP_MS="${DEV_FAKE_STEP_MS:-2500}"  # pace each simulated stage so you can watch the arc
export DEV_FREE_EXECUTION=1      # skip the balance check in dev
export DB_NAME="${DB_NAME:-noema_fake}"
export PORT="${PORT:-3001}"
# Serve the built web app (src/platforms/web/app/dist) alongside the bot API on the
# same port by default — fake-mode's whole point is a walkable local app, and a
# visitor-facing walk needs the frontend, not just the API. `npm run build` in
# src/platforms/web/app must have been run first; set SERVE_WEB_APP=0 to skip.
export SERVE_WEB_APP="${SERVE_WEB_APP:-1}"
unset WEBHOOK_URL TELEGRAM_WEBHOOK_URL   # localhost webhook + Telegram long-polling

echo "[run-fake] DEV_FAKE_POD on — pods are simulated, no GPU will be provisioned, \$0."
echo "[run-fake] DB=$DB_NAME  PORT=$PORT  SERVE_WEB_APP=$SERVE_WEB_APP  (Telegram polling)"
exec npx tsx src/index.ts

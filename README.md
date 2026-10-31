# NOEMA

A provider-neutral AI generation platform — image, video, audio, 3D, chat — built on a
platform-neutral domain core ("the crystal") that speaks through Telegram, a React web app,
and a REST/MCP API from one codebase. See `AGENTS.md` for the domain model and module
boundaries, and `docs/north-star.md` for the design doctrine every architectural decision here
defers to.

---

## What's here today

- **Flow execution** – a flow (`Essentia`/`Modus`) compiles against a provider-neutral compute
  substrate (`Fundamentum`) and dispatches to a GPU pod (RunPod) or an API provider (OpenAI,
  OpenRouter, …) through a single `Cursor` interface
- **Telegram bot** – `/make`, `/chat`, and a universal `/run <flow>` against a broad seeded flow
  catalog (image, video, audio, 3D, captioning), plus a stateful session UI (warm-studio
  management, a model/LoRA picker, saved personal flows)
- **Web app** – dashboard, a schema-driven run card, a flow catalog, a node-graph canvas editor,
  a 3D history explorer, dataset/training/LoRA tooling, an NFT collection pipeline, and account/
  billing screens
- **Concierge** – a tool-using assistant that can propose a flow + quote for the user to confirm,
  or propose one of a small set of allow-listed writes (never execute one unprompted)
- **Partner widget** – an embeddable run panel + gallery for third parties
- **On-chain credits** – `CreditVault` (deployed on Ethereum mainnet and Base) for identified
  deposits, plus an anonymous ZK credit system (`arcanum`) in active development per
  `docs/north-star.md`'s privacy doctrine
- **x402 agent payments** – pay-per-call machine-to-machine settlement for on-chain agents
- **LoRA resolution** – trigger-word detection shared between the picker UI and the compiler, so
  what a user sees matches what actually runs

Only two one-word commands (`make`, `chat`) are promoted as "canon verbs" today — see
`docs/capability-map.md` for the full planned command surface and what's gating the rest. A
Discord adapter existed in the pre-rewrite codebase; it is **not** currently part of the crystal
and is tracked as a deliberately deferred rebuild in `docs/reference/discord-parity.md`, not a
live feature.

---

## Privacy

Noema's privacy model is built around a "full case, simple case falls out as config" doctrine
(`docs/north-star.md`): identified use (Telegram, a logged-in web session) is the simple,
collapsed form of a target design where an anonymous user can run generations the platform
cannot link to a deposit. The anonymous ZK credit rail (`arcanum`) and its trusted-setup
ceremony exist and are partially shipped; the privacy-preserving client that completes that
design (a direct tunnel into a confidential GPU enclave) has not shipped yet. In the simple,
identified case, data is stored in MongoDB and cloud storage as normal application data.

---

## Quick Start (Local Development)

1. **Install dependencies**
   ```bash
   npm ci
   ```

2. **Configure environment** – copy `.env-example` to `.env` and fill in at minimum:
   ```env
   MONGODB_URI=mongodb+srv://user:pass@cluster.example.mongodb.net
   BOT_TOKEN=your_telegram_bot_token
   JWT_SECRET=your_secret
   INTERNAL_SECRET=your_secret
   RUNPOD_API_KEY=your_runpod_key
   OPENROUTER_API_KEY=your_openrouter_key
   ```
   `.env-example` documents every variable's failure behavior if left unset — most integrations
   fail closed or degrade loudly rather than silently.

3. **Start the dev server**
   ```bash
   npm run dev
   ```
   For a $0, no-GPU local loop that simulates the full pod lifecycle instead of dispatching a
   real one, use `./scripts/run-fake.sh` with a `.env.fake` (see the script's own header).

4. **Access the application** – the crystal server serves the API; the React web app is served
   from the same process when `STAGING_FRONTEND=1` is set (see `docs/ops/staging-deploy.md` for
   the staging/production split).

Telegram connects automatically once `BOT_TOKEN` is configured.

---

## Testing

```bash
npm run typecheck       # tsc --noEmit
npm run test:hermetic   # no live DB required — this is the CI-enforced gate
```

`npm run test:crystal` exercises the full crystal/ledger suite against a real MongoDB and is run
separately, outside the hermetic gate (see `AGENTS.md`).

---

## Production Deployment

Noema runs as a single Docker container (built via the repo's multi-stage `Dockerfile`) behind
Caddy as a reverse proxy. See `docs/ops/staging-deploy.md` for the actual deploy runbook,
including the droplet's role as the real source of truth for live configuration.

### Server Requirements

Tested on a DigitalOcean droplet:
- Ubuntu 22.04 with Docker
- 1 vCPU, 1 GB RAM, 25 GB SSD — swap required for builds (see below)

### Deployment Steps

```bash
ssh root@your-server-ip
git clone https://github.com/monygroupcorp/noema.git
cd noema
# copy .env with production credentials
./deploy.sh
```

Update with `git pull && ./deploy.sh`.

### Swap Configuration (required for 1GB RAM)

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

### Caddy Reverse Proxy

```
yourdomain.com {
    encode zstd gzip
    reverse_proxy hyperbot:4000
}
```

Reload after changes: `sudo systemctl reload caddy`.

### Firewall

| Port | Source | Purpose |
|------|--------|---------|
| 22 | Your IP only | SSH |
| 80 | 0.0.0.0/0 | HTTP (Caddy redirect) |
| 443 | 0.0.0.0/0 | HTTPS |

---

## Adding a flow

A flow is an `Essentia` registered against a `Fundamentum` (see `AGENTS.md` for the vocabulary
and `docs/adr/0005-fundamentum-substrate-primitive.md` for why compute substrate and flow are
separate primitives). See `src/crystal/seeds/essentiae.ts` for worked examples spanning
ComfyUI graphs, LLM inference, and script-backed flows.

---

## Contributing

Start at `AGENTS.md` — it is the authoritative entry point for the domain model, module
boundaries, and the hermetic verify loop CI runs on every PR. A signed CLA (`CLA.md`) is
required before a first PR merges. Commits follow Conventional Commits.

---

## License

See `LICENSE` for full terms. The project's longer-term licensing posture — which parts of the
stack may ship under a more permissive license — is tracked as an open architectural decision in
`docs/adr/0012-licensing-source-and-models.md`.

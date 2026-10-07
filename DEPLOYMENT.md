# Cloudflare Deployment (Demo / POC)

Everything runs on Cloudflare with a single `wrangler deploy`:

```
Browser ──► Cloudflare Worker (architecture-workbench)
              ├── /*      → static Vite SPA (assets binding, SPA fallback)
              └── /api/*  → Cloudflare Container (Fastify backend, port 5174)
```

- **Worker** (`worker/index.ts`): serves `dist/` and proxies `/api/*` to the container. Same-origin, so no CORS/cookie-domain issues.
- **Container** (`Dockerfile`): Node 20 + `tsx server/index.ts`. SQLite DB and file uploads live on the container's local disk.

## ⚠️ Ephemeral storage (accepted for demo)

The container filesystem is **wiped on restart, redeploy, or sleep** (`sleepAfter: 30m` in `worker/index.ts`). That means:

- SQLite database (`data/workbench.sqlite`) — all projects, documents, chat history, QA artifacts, users/sessions, audit events — **resets to the seeded demo state**.
- Uploaded files (`data/uploads`, `data/qa-evidence`, `data/visuals`) — **deleted**; DB rows referencing them go too (fresh DB), so no dangling refs after a reset.
- The app is pinned to **one container instance** (`max_instances: 1`) because SQLite is single-writer. Do not raise this.

Production hardening (future): migrate `server/db.ts` to **D1** and file storage to **R2**, replace the monitor `setInterval` with a **Cron Trigger**.

## Prerequisites

1. Cloudflare account with **Workers Paid plan** (Containers require the paid plan).
2. A container builder. With Docker Desktop, `wrangler deploy` can build from
   the Dockerfile directly. **With Podman (what this machine uses)**, wrangler's
   local digest pinning is incompatible, so the image is pre-pushed to the
   Cloudflare registry instead — see "Deploy (Podman workflow)" below.
3. Wrangler auth: `npx wrangler login`

## Configure secrets & vars

Secrets (encrypted, per-Worker):

```sh
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put ADO_PAT          # optional — Azure DevOps integration
npx wrangler secret put WEBHOOK_SECRET   # optional — ADO webhook auth
```

Plain vars: add a `"vars"` block to `wrangler.jsonc`, e.g.

```jsonc
"vars": {
  "OPENAI_MODEL": "gpt-5.6-luna",
  "OPENAI_BETA_RESPONSES_MODEL": "gpt-5.6-luna",
  "AUTH_REQUIRED": "false",
  "ADO_ORG_URL": "https://dev.azure.com/your-org"
}
```

The Worker forwards these into the container process env — see the key list in `worker/index.ts` (add new keys there if you introduce more).

Full catalogue of supported variables: `.env.example`.

## Deploy (Podman workflow — verified working)

This is the exact sequence used for the live deployment at
`https://architecture-workbench.mkbenon1.workers.dev`:

```sh
# One-time: make sure the Podman VM is running
podman machine start
export DOCKER_HOST="unix://$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}')"

# 1. Build frontend + typecheck
npm ci
npm run build

# 2. Build the backend image (docker manifest format is required by the CF registry)
podman build --format=docker --platform linux/amd64 -t architecture-workbench-api:deploy .

# 3. Push it to the Cloudflare managed registry via the shim
#    (strips --provenance, forces --format=docker on push)
npx wrangler containers push architecture-workbench-api:deploy \
  --path-to-docker "$(pwd)/scripts/podman-docker-shim.sh"

# 4. Deploy the Worker + container app
#    wrangler.jsonc "image" points at the pushed registry tag.
npx wrangler deploy
```

Re-deploying a new backend image: repeat steps 2–4 (same tag overwrites).
Frontend-only changes: `npm run build && npx wrangler deploy`.

With Docker Desktop instead of Podman, you can switch `"image"` in
`wrangler.jsonc` back to `"./Dockerfile"` and just run `npm run cf:deploy`.

First deploy provisions the container (takes a few minutes — watch
Dashboard → Workers & Pages → architecture-workbench). Wrangler prints the URL,
e.g. `https://architecture-workbench.<account>.workers.dev`.

### Local Cloudflare simulation

```sh
npm run cf:dev        # wrangler dev — runs Worker + container locally (needs Docker)
```

Regular local development (no Cloudflare, hot reload) is unchanged: `npm run dev`.

## Smoke tests after deploy

```sh
BASE=https://architecture-workbench.<account>.workers.dev

# 1. API health (also cold-starts the container — first call may take ~10-30s)
curl -s $BASE/api/health | jq

# 2. SPA loads
curl -s -o /dev/null -w "%{http_code}\n" $BASE/

# 3. Seeded data present
curl -s $BASE/api/projects | jq '.projects | length'

# 4. SSE stream connects (Ctrl-C to stop)
curl -N $BASE/api/events
```

Then in the browser: open the app, start a chat (verifies OpenAI key + SSE streaming), and upload a reference document (verifies multipart + disk writes).

## Custom domain (optional)

Cloudflare dashboard → Workers & Pages → `architecture-workbench` → Settings → Domains & Routes → add your domain/route. If auth is enabled, also set `COOKIE_SECURE=true` var.

## Known limits on Cloudflare Containers

- Request body limit applies at the Worker layer (500 MB on paid plans — fine for the app's 50 MB upload cap).
- Cold start after sleep: expect the first `/api/*` request to take several seconds while the container boots and reseeds the DB.
- `instance_type: "standard-1"` = 4 GiB memory, ½ vCPU. Bump in `wrangler.jsonc` if agent runs need more.

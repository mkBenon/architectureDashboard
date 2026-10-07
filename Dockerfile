# Architecture Workbench API — Cloudflare Containers image
#
# Demo/POC note: the container filesystem is EPHEMERAL. The SQLite database
# (data/workbench.sqlite) and uploaded files (data/uploads, data/qa-evidence,
# data/visuals) are lost whenever the container restarts or is redeployed.

FROM node:20-slim

WORKDIR /app

# Build toolchain for better-sqlite3 (native module compiled from source
# when a matching prebuilt binary is unavailable).
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies first for better layer caching. tsx (used to run the
# TypeScript server) is a devDependency, so we install the full tree.
COPY package.json package-lock.json ./
RUN npm ci

# Server runtime sources (server imports from src/, shared/, and root .mjs files).
COPY server ./server
COPY shared ./shared
COPY src/bmadCatalog.ts ./src/bmadCatalog.ts
COPY ado-client.mjs contract-core.mjs ./
COPY agent-knowledge ./agent-knowledge

ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=5174

EXPOSE 5174

CMD ["npx", "tsx", "server/index.ts"]

# AGENTS.md

## Scope

This file applies to the public Docker deployment repository at the project
root. More specific `AGENTS.md` files override it for their subtrees.

If `AGENTS.local.md` exists, read it after this file. It contains private host
details and is intentionally ignored by Git. Never copy values from that file
into tracked files, commit messages, test snapshots, or user-facing output.

Before changing anything under `afilmory/`, also read
`afilmory/AGENTS.md` and the nearest instructions in that nested repository.

## Repository Shape

This checkout has two Git worktrees:

- The root repository contains the Docker deployment wrapper.
- `afilmory/` is a separate checkout of the companion
  `WAAutoMaton/afilmory-wa` application fork. Keep
  `Afilmory/Afilmory` configured as its `upstream` remote.

Inspect both before editing:

```sh
git status --short --branch
git -C afilmory status --short --branch
```

Preserve pre-existing changes in both worktrees. The outer repository ignores
`afilmory/`; changes to application source must be committed in the nested
repository, not staged as an embedded repository or accidental gitlink.

Important root files:

- `Dockerfile`: builds the local production image from `afilmory/`.
- `docker-compose.yaml`: public, environment-driven Compose definition.
- `entrypoint.sh`: initializes cache links, builds the SPA, and starts the
  custom server.
- `update-cache.sh`: refreshes persistent thumbnails and manifest data.
- `server.mjs`: serves SPA assets, originals, and thumbnails.
- `config.example.json`: public site configuration template.
- `builder.config.example.ts`: public local-storage builder template.
- `.env.example`: public host-path and runtime-variable template.
- `nginx-afilmory.example.conf`: public reverse-proxy example.

Relevant nested areas:

- `afilmory/apps/web`: React/Vite SPA used by this deployment.
- `afilmory/packages/builder`: manifest, EXIF, and thumbnail pipeline.
- `afilmory/apps/ssr` and `afilmory/be`: available upstream, but not used by
  this custom SPA container.

## Public And Local Configuration

The public repository contains examples only. These local files are required
for a configured deployment and must remain untracked:

- `.env`
- `config.json`
- `builder.config.ts`
- `nginx-afilmory.conf` when a host-specific copy is kept in this directory
- `docker-compose.override.yaml`
- `AGENTS.local.md`

Initialize a new checkout with:

```sh
cp .env.example .env
cp config.example.json config.json
cp builder.config.example.ts builder.config.ts
```

Do not use `git add -f` on local configuration. Before committing, scan the
public diff for absolute host paths, private domains, personal gallery content,
and non-placeholder credentials.

The main environment variables are:

- `AFILMORY_PHOTOS_PATH`: host source-photo directory.
- `AFILMORY_DATA_PATH`: host persistent manifest/thumbnail directory.
- `AFILMORY_BIND_ADDRESS`: host address for the published port.
- `AFILMORY_PORT`: host port mapped to container port 3000.
- `BASE_PATH`: optional URL prefix, without a trailing slash.
- `ALPINE_MIRROR`: optional Alpine package mirror hostname.
- `PNPM_REGISTRY`: optional pnpm registry URL.

Container paths `/photos`, `/data`, and `/app` are public runtime contracts and
are not host-specific configuration.

## Production Architecture

The deployment path is intentionally small:

```text
browser
  -> optional host reverse proxy
  -> published Compose port
  -> `node /app/server.mjs`
```

The server maps:

- `${BASE_PATH}/manifest.json` to `/data/photos-manifest.json`, preferring a
  fresh precompressed Brotli or gzip representation.
- `${BASE_PATH}/originals/**` to the read-only `/photos` mount.
- `${BASE_PATH}/thumbnails/**` and `/thumbnails/**` to `/data/thumbnails`.
- All other routes to `/app/apps/web/dist`, with an SPA fallback.

The current deployment does not start Next.js SSR, PostgreSQL, Redis, or the
full Afilmory backend.

## Image And Startup Behavior

The Dockerfile expects all four local inputs to exist before building:

- `afilmory/`
- `config.json`
- `builder.config.ts`
- `.env`

It copies the monorepo, overlays local configuration, installs dependencies,
and installs `entrypoint.sh`, `update-cache.sh`, and `server.mjs`.

At startup, `entrypoint.sh`:

1. Creates `/data/thumbnails`.
2. Links the builder manifest output to `/data/photos-manifest.json`.
3. Links the builder thumbnail output to `/data/thumbnails`.
4. Runs the builder only if the persistent manifest is absent or empty.
5. Builds the Vite SPA using `BASE_PATH` and an external manifest.
6. Precompresses the persistent JSON manifest into
   `/app/apps/web/dist/manifest.json.br` and `manifest.json.gz`.
7. Starts the custom Node server on container port 3000. The SPA fetches the
   JSON manifest before importing modules that consume photo data.

Recreating a container does not refresh an existing manifest. Run the cache
update command explicitly after source photos change.

## Cache And Generated Data

Persistent container paths:

- `/data/photos-manifest.json`
- `/data/thumbnails/`

Runtime-only output:

- `/app/apps/web/dist/manifest.json.br`
- `/app/apps/web/dist/manifest.json.gz`
- `/app/apps/web/dist/**`

The host locations are supplied by `AFILMORY_DATA_PATH` and must not be written
into public files. Do not edit generated manifest or thumbnails manually, and
never delete a cache directory without explicit authorization and a validated
target.

There is no remote cache in the example builder configuration. A deployment
can opt into upstream plugins through its ignored local `builder.config.ts`.

## Cache Updates

Cache updates write persistent data and may process many large files. Run them
only when requested:

```sh
# Incremental update
docker compose exec afilmory /update-cache.sh

# Incremental update plus SPA/RSS/sitemap rebuild
docker compose exec afilmory /update-cache.sh --rebuild-spa

# Full metadata and thumbnail rebuild
docker compose exec afilmory /update-cache.sh --force

# Rebuild thumbnails for every photo
docker compose exec afilmory /update-cache.sh --force-thumbnails

# Rebuild manifest metadata while reusing thumbnails where possible
docker compose exec afilmory /update-cache.sh --force-manifest
```

Incremental selection uses the provider fingerprint when available (for
example S3 ETag, GitHub SHA, or the local mtime/ctime/size fingerprint), with
size and mtime as fallbacks. A changed source invalidates its thumbnail,
blurhash, EXIF, tone analysis, and derived location. Thumbnail checks use the
configured digest-suffixed photo ID.

Manifests are replaced atomically. `update-cache.sh` also holds
`/data/.update-cache.lock` so a second cache writer fails instead of corrupting
the runtime files. Originals and thumbnails use HTTP validators rather than an
immutable cache policy, allowing same-URL replacements to be revalidated.

After upgrading a manifest created before source fingerprints were stored, the
next incremental run reprocesses fingerprint-capable entries once. A plain
incremental update still does not rebuild Vite-time RSS or sitemap output; use
`--rebuild-spa` when those files must change.

## Read-Only Inspection

Prefer Compose and container paths so diagnostics stay portable:

```sh
docker compose ps --all
docker compose images
docker compose exec afilmory du -sh /data /data/thumbnails
docker compose exec afilmory sh -lc 'find /data/thumbnails -maxdepth 1 -type f | wc -l'
curl -fsSI "http://127.0.0.1:${AFILMORY_PORT:-3000}${BASE_PATH:-}/"
```

Do not print the complete manifest; it can be large and contains photo
metadata. Consult `AGENTS.local.md` for host-specific endpoints and paths.

## Verification

For root deployment changes, run the smallest relevant checks:

```sh
sh -n entrypoint.sh
sh -n update-cache.sh
node --check server.mjs
node --check compress-manifest.mjs
docker compose config --quiet
```

Do not build, recreate, or restart a production container unless the request
authorizes deployment-impacting work.

For nested source changes, follow the nearest nested `AGENTS.md`. Common checks
include:

```sh
pnpm --filter @afilmory/web type-check
pnpm --filter @afilmory/builder type-check
```

Before every public commit, verify both worktrees and inspect the exact staged
diff. Do not push either repository unless explicitly requested.

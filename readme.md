# Afilmory Docker Deployment

<p align="center">
  <a href="readme.md">English</a>
  ·
  <a href="readme.zh-CN.md">Simplified Chinese</a>
</p>

A Docker deployment wrapper for
[Afilmory](https://github.com/Afilmory/Afilmory). It builds the Vite gallery,
generates a persistent photo manifest and thumbnails, and serves local photos
through a small Node.js server.

## Requirements

- Docker with Docker Compose
- A local checkout of the Afilmory source repository
- A directory containing source photos

## Setup

### 1. Prepare the application source

The Docker build expects the compatible Afilmory fork at `./afilmory`. This
fork contains the base-path, external-manifest, and incremental-cache fixes
used by this deployment wrapper:

```sh
git clone https://github.com/WAAutoMaton/afilmory-wa.git afilmory
git -C afilmory remote add upstream https://github.com/Afilmory/Afilmory.git
```

The source checkout remains its own Git repository and is intentionally ignored
by this deployment repository. Pull upstream changes through the companion fork
instead of replacing the checkout with an unpatched upstream tree.

### 2. Create local configuration

Copy the public templates to their ignored local filenames:

```sh
cp .env.example .env
cp config.example.json config.json
cp builder.config.example.ts builder.config.ts
```

Edit the local files for your deployment. Do not commit them.

The main `.env` values are:

```env
AFILMORY_PHOTOS_PATH=/path/to/your/photos
AFILMORY_DATA_PATH=./afilmory-data
AFILMORY_BIND_ADDRESS=127.0.0.1
AFILMORY_PORT=3000
BASE_PATH=
```

- `AFILMORY_PHOTOS_PATH` is mounted read-only at `/photos`.
- `AFILMORY_DATA_PATH` stores the persistent manifest and thumbnails.
- `BASE_PATH` can be empty for `/` or a prefix such as `/gallery`.
- `ALPINE_MIRROR` and `PNPM_REGISTRY` are optional build-time mirrors.

`config.json` controls gallery identity and presentation.
`builder.config.ts` controls the storage provider and photo processing.

The local-storage template uses a digest suffix in generated photo IDs to avoid
collisions between equal filenames in different directories.

### 3. Build and start

```sh
docker compose up -d --build
```

The default public template binds to `127.0.0.1:3000`. Adjust `.env` when the
service must listen on another address or port.

Check the service:

```sh
docker compose ps
curl -I http://127.0.0.1:3000/
```

## Persistent Data

Compose mounts two directories:

| Purpose | Host setting | Container path |
| --- | --- | --- |
| Source photos | `AFILMORY_PHOTOS_PATH` | `/photos:ro` |
| Manifest and thumbnails | `AFILMORY_DATA_PATH` | `/data:rw` |

The generated cache contains:

- `/data/photos-manifest.json`
- `/data/thumbnails/`

The SPA fetches the persistent manifest from `${BASE_PATH}/manifest.json`
before loading photo-dependent modules. Whenever the container starts or the
update script runs, it creates runtime-only Brotli and gzip representations in
`/app/apps/web/dist/`; the server negotiates the smallest supported response
and falls back to the original JSON for clients that do not support either
encoding.

## Updating Photos

After adding, changing, or removing source photos, run:

```sh
docker compose exec afilmory /update-cache.sh
```

Useful variants:

```sh
# Also rebuild RSS, sitemap, and SPA output
docker compose exec afilmory /update-cache.sh --rebuild-spa

# Reprocess all metadata and thumbnails
docker compose exec afilmory /update-cache.sh --force

# Rebuild only thumbnail-derived data for every photo
docker compose exec afilmory /update-cache.sh --force-thumbnails
```

Incremental mode scans the complete source tree but processes only new or
changed source fingerprints and entries with missing thumbnails. A changed
source regenerates its thumbnail and derived metadata. The first update after
upgrading an older manifest may reprocess existing entries once to record their
fingerprints.

Only one cache update can run at a time. The script uses a lock in `/data` and
atomically replaces the runtime manifest. A plain update does not rebuild RSS
or sitemap output; use `--rebuild-spa` when those generated files must change.

## Reverse Proxy

`nginx-afilmory.example.conf` contains example location blocks for a gallery
served below a URL prefix. Copy it to an ignored local file or integrate the
relevant blocks into the host's existing Nginx configuration. Keep its path in
sync with `BASE_PATH`.

The thumbnail route must also be proxied because generated thumbnail URLs
currently use the root `/thumbnails/` path.

## Local Files

These files are intentionally excluded from Git:

- `.env`
- `config.json`
- `builder.config.ts`
- `nginx-afilmory.conf`
- `docker-compose.override.yaml`
- `AGENTS.local.md`
- `afilmory/`
- Generated photos, cache, dependencies, and build output

Only their example counterparts belong in the public repository.

## License

MIT License (c) 2025

#!/bin/sh
set -eu

BASE_PATH="${BASE_PATH:-}"
VITE_BASE="${BASE_PATH:-/}/"
echo "[entrypoint] BASE_PATH=${BASE_PATH}  VITE_BASE=${VITE_BASE}"

# ----- ensure data directories exist -----
mkdir -p /data/thumbnails

# ----- symlink builder outputs to mounted /data -----
# Chain: packages/data/src/photos-manifest.json
#   -> ../../../apps/web/src/data/photos-manifest.json (existing repo symlink)
#   -> /data/photos-manifest.json (our symlink)
ln -sfn /data/photos-manifest.json /app/apps/web/src/data/photos-manifest.json

# Thumbnails: builder writes to apps/web/public/thumbnails -> /data/thumbnails
rm -rf /app/apps/web/public/thumbnails
ln -sfn /data/thumbnails /app/apps/web/public/thumbnails

# ----- run builder if manifest is missing or empty -----
if [ ! -f /data/photos-manifest.json ] || [ ! -s /data/photos-manifest.json ]; then
  echo "[entrypoint] No manifest found — running builder (this may take a while)..."
  pnpm run build:manifest
  echo "[entrypoint] Builder finished."
else
  echo "[entrypoint] Manifest exists ($(wc -c < /data/photos-manifest.json) bytes)."
  echo "[entrypoint] Skipping builder. Run /update-cache.sh to refresh."
fi

# ----- build the SPA -----
# Remove thumbnails symlink first so Vite does NOT copy them into dist/
rm -f /app/apps/web/public/thumbnails
mkdir -p /app/apps/web/public/thumbnails

echo "[entrypoint] Building SPA with base=${VITE_BASE} (manifest external)..."
AFILMORY_EMBED_MANIFEST=false cd /app/apps/web && pnpm exec vite build --base "$VITE_BASE"
echo "[entrypoint] SPA build finished."

# ----- generate standalone manifest.js from mounted /data -----
echo "[entrypoint] Generating manifest.js..."
echo -n 'window.__MANIFEST__=' > /app/apps/web/dist/manifest.js
cat /data/photos-manifest.json >> /app/apps/web/dist/manifest.js
echo ';' >> /app/apps/web/dist/manifest.js
echo "[entrypoint] manifest.js generated ($(wc -c < /app/apps/web/dist/manifest.js) bytes)"

# ----- start server -----
echo "[entrypoint] Starting server on :3000"
exec node /app/server.mjs

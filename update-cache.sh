#!/bin/sh
# Update thumbnails and manifest after changing the configured photo source.
#
# Usage from host:
#   docker compose exec afilmory /update-cache.sh                 # incremental (fast)
#   docker compose exec afilmory /update-cache.sh --force          # full rebuild
#   docker compose exec afilmory /update-cache.sh --force-thumbnails
#   docker compose exec afilmory /update-cache.sh --rebuild-spa    # also rebuild frontend
set -eu

BASE_PATH="${BASE_PATH:-}"
VITE_BASE="${BASE_PATH:-/}/"
echo "[update] BASE_PATH=${BASE_PATH}  VITE_BASE=${VITE_BASE}"

# ----- parse flags -----
BUILDER_FLAGS=""
REBUILD_SPA=false

for arg in "$@"; do
  case "$arg" in
    --force|--force-manifest|--force-thumbnails)
      BUILDER_FLAGS="${BUILDER_FLAGS} ${arg}"
      REBUILD_SPA=true
      ;;
    --rebuild-spa)
      REBUILD_SPA=true
      ;;
    *)
      echo "[update] Unknown option: ${arg}"
      echo "Usage: /update-cache.sh [--force] [--force-manifest] [--force-thumbnails] [--rebuild-spa]"
      exit 1
      ;;
  esac
done

# ----- symlink builder outputs to /data -----
mkdir -p /data/thumbnails
ln -sfn /data/photos-manifest.json /app/apps/web/src/data/photos-manifest.json
rm -rf /app/apps/web/public/thumbnails
ln -sfn /data/thumbnails /app/apps/web/public/thumbnails

# ----- run builder (incremental by default) -----
echo "[update] Running builder${BUILDER_FLAGS}..."
# shellcheck disable=SC2086
pnpm run build:manifest -- ${BUILDER_FLAGS}
echo "[update] Builder finished."

# ----- regenerate manifest.js from updated manifest -----
echo "[update] Generating manifest.js..."
echo -n 'window.__MANIFEST__=' > /app/apps/web/dist/manifest.js
cat /data/photos-manifest.json >> /app/apps/web/dist/manifest.js
echo ';' >> /app/apps/web/dist/manifest.js
echo "[update] manifest.js generated ($(wc -c < /app/apps/web/dist/manifest.js) bytes)"

# ----- optionally rebuild SPA -----
if [ "$REBUILD_SPA" = true ]; then
  rm -f /app/apps/web/public/thumbnails
  mkdir -p /app/apps/web/public/thumbnails

  echo "[update] Rebuilding SPA (manifest external)..."
  AFILMORY_EMBED_MANIFEST=false cd /app/apps/web && pnpm exec vite build --base "$VITE_BASE"
  echo "[update] SPA rebuild finished."

  # regenerate manifest.js again since dist/ was replaced by vite build
  echo "[update] Re-generating manifest.js after SPA build..."
  echo -n 'window.__MANIFEST__=' > /app/apps/web/dist/manifest.js
  cat /data/photos-manifest.json >> /app/apps/web/dist/manifest.js
  echo ';' >> /app/apps/web/dist/manifest.js
  echo "[update] manifest.js generated ($(wc -c < /app/apps/web/dist/manifest.js) bytes)"
fi

echo "[update] Done! Refresh your browser to see new photos."

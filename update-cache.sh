#!/bin/sh
# Update thumbnails and manifest after changing the configured photo source.
#
# Usage from host:
#   docker compose exec afilmory /update-cache.sh                 # incremental (fast)
#   docker compose exec afilmory /update-cache.sh --force          # full rebuild
#   docker compose exec afilmory /update-cache.sh --force-thumbnails
#   docker compose exec afilmory /update-cache.sh --rebuild-spa    # also rebuild frontend
set -eu

normalize_base_path() {
  value="${1:-}"
  while [ -n "$value" ] && [ "${value#/}" != "$value" ]; do
    value="${value#/}"
  done
  while [ -n "$value" ] && [ "${value%/}" != "$value" ]; do
    value="${value%/}"
  done

  if [ -n "$value" ]; then
    printf '/%s' "$value"
  fi
}

BASE_PATH="$(normalize_base_path "${BASE_PATH:-}")"
export BASE_PATH
if [ -n "$BASE_PATH" ]; then
  VITE_BASE="${BASE_PATH}/"
else
  VITE_BASE="/"
fi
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

# ----- prevent concurrent cache writers -----
LOCK_DIR=/data/.update-cache.lock
MANIFEST_TMP=""
LOCK_ACQUIRED=false

cleanup() {
  if [ -n "$MANIFEST_TMP" ]; then
    rm -f "$MANIFEST_TMP"
  fi
  if [ "$LOCK_ACQUIRED" = true ] && [ -f "$LOCK_DIR/pid" ] && [ "$(cat "$LOCK_DIR/pid")" = "$$" ]; then
    rm -f "$LOCK_DIR/pid"
    rmdir "$LOCK_DIR" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "[update] Another cache update is running (lock: ${LOCK_DIR})." >&2
  echo "[update] If no update process exists, remove the stale lock directory manually." >&2
  exit 1
fi
if ! printf '%s\n' "$$" > "$LOCK_DIR/pid"; then
  rm -f "$LOCK_DIR/pid"
  rmdir "$LOCK_DIR" 2>/dev/null || true
  echo "[update] Unable to initialize cache update lock: ${LOCK_DIR}" >&2
  exit 1
fi
LOCK_ACQUIRED=true

write_manifest_js() {
  target=/app/apps/web/dist/manifest.js
  MANIFEST_TMP="${target}.tmp.$$"
  {
    printf '%s' 'window.__MANIFEST__='
    cat /data/photos-manifest.json
    printf '%s\n' ';'
  } > "$MANIFEST_TMP"
  mv -f "$MANIFEST_TMP" "$target"
  MANIFEST_TMP=""
}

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
write_manifest_js
echo "[update] manifest.js generated ($(wc -c < /app/apps/web/dist/manifest.js) bytes)"

# ----- optionally rebuild SPA -----
if [ "$REBUILD_SPA" = true ]; then
  rm -f /app/apps/web/public/thumbnails
  mkdir -p /app/apps/web/public/thumbnails

  echo "[update] Rebuilding SPA (manifest external)..."
  cd /app/apps/web
  AFILMORY_EMBED_MANIFEST=false pnpm exec vite build --base "$VITE_BASE"
  echo "[update] SPA rebuild finished."

  # regenerate manifest.js again since dist/ was replaced by vite build
  echo "[update] Re-generating manifest.js after SPA build..."
  write_manifest_js
  echo "[update] manifest.js generated ($(wc -c < /app/apps/web/dist/manifest.js) bytes)"
fi

echo "[update] Done! Refresh your browser to see new photos."

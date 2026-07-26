FROM node:20-alpine

WORKDIR /app

ARG ALPINE_MIRROR=""
ARG PNPM_REGISTRY="https://registry.npmjs.org"
ENV PNPM_REGISTRY=${PNPM_REGISTRY}

# Optionally replace the default Alpine package host.
RUN if [ -n "$ALPINE_MIRROR" ]; then \
      sed -i "s/dl-cdn.alpinelinux.org/$ALPINE_MIRROR/g" /etc/apk/repositories; \
    fi

# System deps for image processing:
#   perl                       — exiftool-vendored's bundled exiftool script
#   vips, vips-dev             — sharp image processing (runtime + build)
#   libheif, libheif-dev       — HEIC/HEIF library (runtime + build)
#   x265-libs, libde265        — HEVC decoder (enables HEIC for modern iPhones)
#   libheif-tools              — heif-convert CLI fallback
#   python3, make, g++         — build native addons (removed after install)
RUN apk add --no-cache \
    curl \
    perl \
    vips \
    vips-dev \
    libheif \
    libheif-dev \
    libheif-tools \
    x265-libs \
    libde265 \
    python3 \
    make \
    g++ \
    git

RUN corepack enable && corepack prepare pnpm@10.29.3 --activate

# Use the configured package registry.
RUN pnpm config set registry "$PNPM_REGISTRY"

# Copy monorepo source
COPY afilmory/ ./

# Override with our configs (must exist before pnpm install so preinstall.sh skips defaults)
COPY builder.config.ts ./
COPY config.json ./
COPY .env ./

RUN pnpm install --frozen-lockfile

# Remove build-only deps to shrink image
RUN apk del vips-dev libheif-dev python3 make g++

# Copy zeroperl.wasm for client-side EXIF parsing (@uswriting/exiftool loads it via fetch)
RUN mkdir -p apps/web/public && \
    find node_modules -name "zeroperl.wasm" -path "*/esm/*" -exec cp {} apps/web/public/ \; -quit

# Strip inline manifest from HTML (too large for inline, serve as separate file)
COPY strip-manifest.mjs ./strip-manifest.mjs

# Custom server for production serving (handles SPA + photos + thumbnails)
COPY server.mjs ./server.mjs
COPY entrypoint.sh /entrypoint.sh
COPY update-cache.sh /update-cache.sh
RUN chmod +x /entrypoint.sh /update-cache.sh

EXPOSE 3000

ENTRYPOINT ["/entrypoint.sh"]

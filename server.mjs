import { createReadStream, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'

const DIST = resolve(process.env.AFILMORY_SERVER_DIST_PATH || '/app/apps/web/dist')
const PHOTOS_DIR = resolve(process.env.AFILMORY_SERVER_PHOTOS_PATH || '/photos')
const THUMBNAILS_DIR = resolve(process.env.AFILMORY_SERVER_THUMBNAILS_PATH || '/data/thumbnails')
const MANIFEST_PATH = resolve(process.env.AFILMORY_SERVER_MANIFEST_PATH || '/data/photos-manifest.json')
const MANIFEST_BROTLI_PATH = resolve(
  process.env.AFILMORY_SERVER_MANIFEST_BROTLI_PATH || '/app/apps/web/dist/manifest.json.br',
)
const MANIFEST_GZIP_PATH = resolve(
  process.env.AFILMORY_SERVER_MANIFEST_GZIP_PATH || '/app/apps/web/dist/manifest.json.gz',
)
const BASE_PATH = normalizeBasePath(process.env.BASE_PATH || '')
const HOST = process.env.AFILMORY_HOST || '0.0.0.0'
const PORT = Number.parseInt(process.env.PORT || '3000', 10)

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65_535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`)
}

function normalizeBasePath(value) {
  const normalized = value.trim().replace(/^\/+|\/+$/g, '')
  return normalized ? `/${normalized}` : ''
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
}

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
const REVALIDATE_CACHE = 'public, max-age=0, must-revalidate'
const NO_CACHE = 'no-cache'

function resolveWithin(root, relativePath) {
  const target = resolve(root, relativePath)
  if (target !== root && !target.startsWith(`${root}${sep}`)) return null

  try {
    const realRoot = realpathSync(root)
    const realTarget = realpathSync(target)
    return realTarget === realRoot || realTarget.startsWith(`${realRoot}${sep}`) ? realTarget : null
  } catch {
    // Missing paths are handled by serveFile; the lexical boundary is still safe.
    return target
  }
}

function createEtag(stats) {
  return `"${stats.size.toString(16)}-${Math.trunc(stats.mtimeMs).toString(16)}-${Math.trunc(stats.ctimeMs).toString(16)}"`
}

function isNotModified(req, stats, etag) {
  const ifNoneMatch = req.headers['if-none-match']
  if (ifNoneMatch) {
    return ifNoneMatch.split(',').some((candidate) => {
      const normalized = candidate.trim().replace(/^W\//, '')
      return normalized === '*' || normalized === etag
    })
  }

  const ifModifiedSince = req.headers['if-modified-since']
  if (!ifModifiedSince) return false
  const timestamp = Date.parse(ifModifiedSince)
  return Number.isFinite(timestamp) && Math.floor(stats.mtimeMs / 1000) <= Math.floor(timestamp / 1000)
}

function parseRange(rangeHeader, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
  if (!match || (!match[1] && !match[2])) return null

  let start
  let end
  if (!match[1]) {
    const suffixLength = Number.parseInt(match[2], 10)
    if (suffixLength <= 0) return null
    start = Math.max(size - suffixLength, 0)
    end = size - 1
  } else {
    start = Number.parseInt(match[1], 10)
    end = match[2] ? Number.parseInt(match[2], 10) : size - 1
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) {
    return null
  }

  return { start, end: Math.min(end, size - 1) }
}

function serveFile(req, res, filePath, cacheControl, headers = {}) {
  try {
    const stats = statSync(filePath)
    if (!stats.isFile()) return false

    const ext = extname(filePath).toLowerCase()
    res.setHeader('Content-Type', headers.contentType || MIME[ext] || 'application/octet-stream')
    res.setHeader('Cache-Control', cacheControl)
    if (headers.contentEncoding) res.setHeader('Content-Encoding', headers.contentEncoding)
    if (headers.vary) res.setHeader('Vary', headers.vary)
    res.setHeader('Last-Modified', stats.mtime.toUTCString())
    res.setHeader('Accept-Ranges', 'bytes')
    const etag = createEtag(stats)
    res.setHeader('ETag', etag)

    if (isNotModified(req, stats, etag)) {
      res.statusCode = 304
      res.end()
      return true
    }

    let range
    if (req.headers.range) {
      range = parseRange(req.headers.range, stats.size)
      if (!range) {
        res.statusCode = 416
        res.setHeader('Content-Range', `bytes */${stats.size}`)
        res.end()
        return true
      }
    }

    const contentLength = range ? range.end - range.start + 1 : stats.size
    res.setHeader('Content-Length', contentLength)
    if (range) {
      res.statusCode = 206
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stats.size}`)
    }

    if (req.method === 'HEAD') {
      res.end()
      return true
    }

    const stream = createReadStream(filePath, range || undefined)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
    return true
  } catch {
    return false
  }
}

function acceptsEncoding(header, encoding) {
  if (typeof header !== 'string') return false

  let wildcardQuality = 0
  for (const entry of header.split(',')) {
    const [name, ...parameters] = entry.trim().toLowerCase().split(';')
    const qualityParameter = parameters.find((parameter) => parameter.trim().startsWith('q='))
    const quality = qualityParameter ? Number.parseFloat(qualityParameter.trim().slice(2)) : 1
    const normalizedQuality = Number.isFinite(quality) ? quality : 0

    if (name === encoding) return normalizedQuality > 0
    if (name === '*') wildcardQuality = normalizedQuality
  }

  return wildcardQuality > 0
}

function serveManifest(req, res) {
  let sourceStats
  try {
    sourceStats = statSync(MANIFEST_PATH)
  } catch {
    return false
  }

  const variants = [
    { encoding: 'br', path: MANIFEST_BROTLI_PATH },
    { encoding: 'gzip', path: MANIFEST_GZIP_PATH },
  ]

  for (const variant of variants) {
    if (!acceptsEncoding(req.headers['accept-encoding'], variant.encoding)) continue

    try {
      if (statSync(variant.path).mtimeMs < sourceStats.mtimeMs) continue
    } catch {
      continue
    }

    return serveFile(req, res, variant.path, NO_CACHE, {
      contentType: MIME['.json'],
      contentEncoding: variant.encoding,
      vary: 'Accept-Encoding',
    })
  }

  return serveFile(req, res, MANIFEST_PATH, NO_CACHE, {
    contentType: MIME['.json'],
    vary: 'Accept-Encoding',
  })
}

function stripBase(pathname) {
  if (!BASE_PATH) return pathname
  if (BASE_PATH && pathname.startsWith(BASE_PATH + '/')) {
    return pathname.slice(BASE_PATH.length)
  }
  if (pathname === BASE_PATH) {
    return '/'
  }
  if (pathname === '/thumbnails' || pathname.startsWith('/thumbnails/')) {
    return pathname
  }
  return null
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET, HEAD')
    res.end('Method Not Allowed')
    return
  }

  let url
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  } catch {
    res.statusCode = 400
    res.end('Bad Request')
    return
  }
  const rawPath = url.pathname

  // Strip base path prefix, then decode percent-encoded chars (e.g. %E7%85%A7 → 照片)
  let pathname = stripBase(rawPath)
  if (pathname === null) {
    res.statusCode = 404
    res.end('Not Found')
    return
  }
  try {
    pathname = decodeURIComponent(pathname)
  } catch {
    // invalid encoding, serve 400
    res.statusCode = 400
    res.end('Bad Request')
    return
  }

  if (pathname.includes('\0')) {
    res.statusCode = 400
    res.end('Bad Request')
    return
  }

  if (pathname === '/manifest.json') {
    if (serveManifest(req, res)) return
    res.statusCode = 404
    res.end('Manifest not found')
    return
  }

  // Route: /originals/* -> /photos/*
  if (pathname.startsWith('/originals/')) {
    const rel = pathname.slice('/originals/'.length)
    const filePath = resolveWithin(PHOTOS_DIR, rel)
    if (!filePath) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }
    if (serveFile(req, res, filePath, REVALIDATE_CACHE)) return
    res.statusCode = 404
    res.end('Photo not found')
    return
  }

  // Route: /thumbnails/* -> /data/thumbnails/*
  if (pathname.startsWith('/thumbnails/')) {
    const rel = pathname.slice('/thumbnails/'.length)
    const filePath = resolveWithin(THUMBNAILS_DIR, rel)
    if (!filePath) {
      res.statusCode = 403
      res.end('Forbidden')
      return
    }
    if (serveFile(req, res, filePath, REVALIDATE_CACHE)) return
    res.statusCode = 404
    res.end('Thumbnail not found')
    return
  }

  // SPA: serve file from dist, fallback to index.html
  const filePath = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '')
  const staticPath = resolveWithin(DIST, filePath)
  if (!staticPath) {
    res.statusCode = 403
    res.end('Forbidden')
    return
  }
  if (serveFile(req, res, staticPath, pathname.startsWith('/assets/') ? IMMUTABLE_CACHE : NO_CACHE)) return

  // SPA fallback
  if (serveFile(req, res, resolve(DIST, 'index.html'), NO_CACHE)) return

  res.statusCode = 404
  res.end('Not Found')
})

server.listen(PORT, HOST, () => {
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : PORT
  console.log(`[server] Afilmory listening on http://${HOST}:${port}${BASE_PATH || ''}/`)
})

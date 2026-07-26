import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, extname } from 'node:path'

const DIST = '/app/apps/web/dist'
const PHOTOS_DIR = '/photos'
const THUMBNAILS_DIR = '/data/thumbnails'
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '')
const PORT = parseInt(process.env.PORT || '3000', 10)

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

function serveFile(res, filePath, cache) {
  try {
    if (!existsSync(filePath)) return false
    const stats = statSync(filePath)
    if (!stats.isFile()) return false

    const ext = extname(filePath).toLowerCase()
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
    if (cache) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      res.setHeader('Cache-Control', 'no-cache')
    }
    res.setHeader('Content-Length', stats.size)
    createReadStream(filePath).pipe(res)
    return true
  } catch {
    return false
  }
}

function stripBase(pathname) {
  if (BASE_PATH && pathname.startsWith(BASE_PATH + '/')) {
    return pathname.slice(BASE_PATH.length)
  }
  if (pathname === BASE_PATH) {
    return '/'
  }
  return pathname
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const rawPath = url.pathname

  // Strip base path prefix, then decode percent-encoded chars (e.g. %E7%85%A7 → 照片)
  let pathname = stripBase(rawPath)
  try {
    pathname = decodeURIComponent(pathname)
  } catch {
    // invalid encoding, serve 400
    res.statusCode = 400
    res.end('Bad Request')
    return
  }

  // Security: prevent directory traversal
  if (pathname.includes('..')) {
    res.statusCode = 403
    res.end('Forbidden')
    return
  }

  // Route: /originals/* -> /photos/*
  if (pathname.startsWith('/originals/')) {
    const rel = pathname.slice('/originals/'.length)
    if (serveFile(res, join(PHOTOS_DIR, rel), true)) return
    res.statusCode = 404
    res.end('Photo not found')
    return
  }

  // Route: /thumbnails/* -> /data/thumbnails/*
  if (pathname.startsWith('/thumbnails/')) {
    const rel = pathname.slice('/thumbnails/'.length)
    if (serveFile(res, join(THUMBNAILS_DIR, rel), true)) return
    res.statusCode = 404
    res.end('Thumbnail not found')
    return
  }

  // SPA: serve file from dist, fallback to index.html
  const filePath = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '')
  if (serveFile(res, join(DIST, filePath), pathname.startsWith('/assets/'))) return

  // SPA fallback
  if (serveFile(res, join(DIST, 'index.html'), false)) return

  res.statusCode = 404
  res.end('Not Found')
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] Afilmory listening on http://0.0.0.0:${PORT}${BASE_PATH}/`)
})

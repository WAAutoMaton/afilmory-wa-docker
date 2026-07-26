import { readFileSync, writeFileSync } from 'node:fs'

const HTML_PATH = '/app/apps/web/dist/index.html'
const MANIFEST_JS_PATH = '/app/apps/web/dist/manifest.js'
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '')
const MANIFEST_URL = `${BASE_PATH}/manifest.js`

const html = readFileSync(HTML_PATH, 'utf-8')

// Replace the huge inline manifest with a small script tag that loads manifest.js
const stripped = html.replace(
  /<script id="manifest">window\.__MANIFEST__\s*=\s*\{[\s\S]*?\}<\/script>/,
  `<script id="manifest" src="${MANIFEST_URL}"></script>`,
)

// Extract the manifest data and write as a standalone JS file
const match = html.match(
  /(<script id="manifest">)(window\.__MANIFEST__\s*=\s*\{[\s\S]*?\})(<\/script>)/,
)

if (match) {
  writeFileSync(MANIFEST_JS_PATH, match[2], 'utf-8')
  writeFileSync(HTML_PATH, stripped, 'utf-8')
  const htmlSize = Buffer.byteLength(stripped) / 1024
  const manifestSize = Buffer.byteLength(match[2]) / 1024
  console.log(`[strip-manifest] HTML: ${htmlSize.toFixed(0)} KB, manifest.js: ${manifestSize.toFixed(0)} KB`)
} else {
  console.log('[strip-manifest] No inline manifest found, skipping')
}

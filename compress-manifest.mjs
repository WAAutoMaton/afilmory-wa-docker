import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { constants, createBrotliCompress, createGzip } from 'node:zlib'

const sourcePath = process.env.AFILMORY_MANIFEST_PATH || '/data/photos-manifest.json'
const outputDirectory = process.env.AFILMORY_MANIFEST_OUTPUT_DIR || '/app/apps/web/dist'
const sourceSize = statSync(sourcePath).size

async function writeCompressedManifest(filename, compressor) {
  const targetPath = `${outputDirectory}/${filename}`
  const temporaryPath = `${targetPath}.tmp.${process.pid}`

  try {
    await pipeline(createReadStream(sourcePath), compressor, createWriteStream(temporaryPath))
    renameSync(temporaryPath, targetPath)
  } catch (error) {
    rmSync(temporaryPath, { force: true })
    throw error
  }

  return statSync(targetPath).size
}

const [brotliSize, gzipSize] = await Promise.all([
  writeCompressedManifest(
    'manifest.json.br',
    createBrotliCompress({
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 5,
        [constants.BROTLI_PARAM_SIZE_HINT]: sourceSize,
      },
    }),
  ),
  writeCompressedManifest('manifest.json.gz', createGzip({ level: 6 })),
])

console.log(
  `[manifest] JSON ${sourceSize} bytes; Brotli ${brotliSize} bytes; gzip ${gzipSize} bytes`,
)

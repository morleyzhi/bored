import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CONFIG } from './config.mjs'
import { InputError } from './errors.mjs'

export const UPLOADS = CONFIG.uploads
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const SIGNATURES = {
  'image/png': { ext: 'png', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/gif': { ext: 'gif', matches: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  'image/webp': { ext: 'webp', matches: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
}
export const IMAGE_TYPES = Object.keys(SIGNATURES)

export const readImage = async (req) => {
  const type = req.headers['content-type']
  if (!SIGNATURES[type]) throw new InputError('Images must be PNG, JPEG, GIF or WebP')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_IMAGE_BYTES) throw new InputError('Images must be 10 MB or smaller')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  if (!SIGNATURES[type].matches(bytes)) throw new InputError(`That file is not a ${SIGNATURES[type].ext.toUpperCase()} image`)
  return { type, bytes }
}

export const saveImageFile = async ({ type, bytes }) => {
  await mkdir(UPLOADS, { recursive: true })
  const path = join(UPLOADS, `${randomUUID()}.${SIGNATURES[type].ext}`)
  await writeFile(path, bytes)
  return path
}

import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, join, sep } from 'node:path'
import { ForbiddenError } from './approvals.mjs'
import { CONFIG } from './config.mjs'

export class MissingImageError extends Error {}

export const LOCAL_IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

const notAllowed = () => new ForbiddenError('That image path is not allowed')
const isImageName = (path) => Object.hasOwn(LOCAL_IMAGE_TYPES, extname(path).toLowerCase())
const realOrNull = (path) => realpath(path).catch(() => null)
const isUnder = (path, roots) => roots.some((root) => path.startsWith(root + sep))

export const resolveLocalImage = async (path, { roots = CONFIG.localImageDirs, home = homedir() } = {}) => {
  if (typeof path !== 'string') throw notAllowed()
  const expanded = path.startsWith('~/') ? join(home, path.slice(2)) : path
  if (!isAbsolute(expanded) || expanded.split(sep).includes('..') || !isImageName(expanded)) throw notAllowed()
  const realRoots = (await Promise.all(roots.map(realOrNull))).filter(Boolean)
  if (!isUnder(expanded, [...roots, ...realRoots])) throw notAllowed()
  const real = await realOrNull(expanded)
  if (!real) throw new MissingImageError('No such image')
  if (!isUnder(real, realRoots) || !isImageName(real)) throw notAllowed()
  return real
}

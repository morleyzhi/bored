import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InputError } from './errors.mjs'

export const LIMITS_FILE = join(import.meta.dirname, 'limits.json')
export const LIMITS = JSON.parse(readFileSync(LIMITS_FILE, 'utf8'))
const EXAMPLES = {
  title: 'Checkout page: 3 fixes shipped, 1 left',
  action: 'Merge #123 now?',
}

export const checkLength = (field, text) => {
  const value = text?.trim() ?? ''
  if (value.length <= LIMITS[field]) return value
  throw new InputError(`The ${field} is ${value.length} characters; the limit is ${LIMITS[field]}. Keep it to one line, e.g. "${EXAMPLES[field]}", and put details in a comment.`)
}

export const lastQuestion = (text) => text.match(/[^.!?\n]*\?/g)?.at(-1)?.trim() ?? null

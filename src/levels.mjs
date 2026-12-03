import { InputError } from './errors.mjs'

export const PRIORITIES = ['critical', 'high', 'medium', 'low']
export const IMPACTS = ['high', 'medium', 'low']

const priorityFromNumber = (number) => (number <= 1 ? 'critical' : number === 2 ? 'high' : number === 3 ? 'medium' : 'low')
const impactFromNumber = (number) => (number >= 7 ? 'high' : number >= 4 ? 'medium' : 'low')
const listText = (levels) => levels.map((level) => level[0].toUpperCase() + level.slice(1)).join(', ')

const parseNumber = (value) => (typeof value === 'number' || /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN)

export const toPriority = (value) => {
  if (value === undefined || value === null || value === '') return null
  const text = String(value).trim().toLowerCase()
  if (PRIORITIES.includes(text)) return text
  const number = parseNumber(text)
  if (Number.isInteger(number) && number <= 9) return priorityFromNumber(number)
  throw new InputError(`Priority must be one of ${listText(PRIORITIES)}`)
}

export const toImpact = (value) => {
  if (value === undefined || value === null || value === '') return null
  const text = String(value).trim().toLowerCase()
  if (IMPACTS.includes(text)) return text
  const number = parseNumber(text)
  if (number <= 10) return impactFromNumber(number)
  throw new InputError(`Impact must be one of ${listText(IMPACTS)}`)
}

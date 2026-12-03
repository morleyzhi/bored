import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { claimAlert, markAlert, queueAlert } from './db.mjs'
import { LIMITS } from './limits.mjs'

import { CONFIG, ROOT } from './config.mjs'

export const IS_LOG_ONLY = CONFIG.isLogOnly
const BIN = join(ROOT, 'bin')
const REPLY = join(BIN, 'board-reply')
const RETRY_MS = 60 * 1000
const ignoreClosedPipe = () => {}
const RELAY_TIMEOUT_MS = 2 * 60 * 1000
const LEASE_MS = RELAY_TIMEOUT_MS + RETRY_MS
const DELIVER_WORKER = join(BIN, 'board-deliver-alert')

export const relay = (forwarded, { timeoutMs = RELAY_TIMEOUT_MS } = {}) =>
  new Promise((done) => {
    const child = spawn('/bin/sh', ['-c', CONFIG.relayCommand], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    child.stdin.on('error', ignoreClosedPipe)
    child.stdin.end(forwarded)
    let output = ''
    const timer = setTimeout(() => {
      process.kill(-child.pid, 'SIGKILL')
      done({ code: -1, output: `killed after ${timeoutMs} ms` })
    }, timeoutMs)
    child.on('close', () => clearTimeout(timer))
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('error', (error) => done({ code: -1, output: error.message }))
    child.on('close', (code) => done({ code, output: output.trim().slice(-500) }))
  })

export const deliver = async ({ id, item_id, message }) => {
  const { code, output } = await relay(message)
  await markAlert({ id, error: code === 0 ? null : `exit ${code}: ${output}`, retryMs: RETRY_MS })
  console.log(new Date().toISOString(), `alert ${id} item ${item_id} relay exit ${code}`, output)
}

const deliverInWorker = (alert) =>
  new Promise((done) => {
    const worker = spawn(process.execPath, [DELIVER_WORKER], { detached: true, stdio: ['pipe', 'inherit', 'inherit'] })
    worker.on('error', (error) => done(console.error(`alert ${alert.id} worker failed:`, error.message)))
    worker.on('close', done)
    worker.stdin.end(JSON.stringify(alert))
  })

let delivering = null
const deliverAll = async () => {
  try {
    for (let alert = await claimAlert({ leaseMs: LEASE_MS }); alert; alert = await claimAlert({ leaseMs: LEASE_MS })) await deliverInWorker(alert)
  } catch (error) {
    console.error('alert delivery failed:', error.message)
  }
}
let isRequested = false
const deliverWhileRequested = async () => {
  while (isRequested) {
    isRequested = false
    await deliverAll()
  }
}
export const deliverPending = () => {
  if (IS_LOG_ONLY) return Promise.resolve()
  isRequested = true
  delivering ??= deliverWhileRequested().finally(() => (delivering = null))
  return delivering
}

setInterval(deliverPending, RETRY_MS).unref()

const describe = (item) =>
  `${item.title}\n${item.id} is ${item.state}, priority ${item.priority ?? '-'}, impact ${item.impact ?? '-'}, holder ${item.holder ?? 'none (unclaimed)'}`

const claimHint = (item) =>
  `This board item is the task itself, and the card shows the ask's first line until you title it. Claim it and write its card in one command: \`${join(BIN, 'board-set')} ${item.id} --as <agent> --state work --area <area> --p <critical|high|medium|low> --impact <high|medium|low> --title "<what the task is, at most ${LIMITS.title} characters>" --why "<what and why, from the ask>"\`. Track it under ${item.id}; do not create a separate item. The ask stays as written.`

export const alertAgents = async ({ item, what, author = CONFIG.owner, isNewTask = false }) => {
  const lines = [`[Board ${item.id} from ${author}] ${what}`, describe(item)]
  if (isNewTask) lines.push(claimHint(item))
  lines.push(`Reply with: ${REPLY} ${item.id} "<text>" (or ${REPLY} --ask --action "<short question>" ${item.id} "<full reply>" to put it in Needs you)`)
  lines.push('Replies render Markdown: use a - or 1. list for 3 or more items, **bold**, `code` and links. Put a phrase the owner must paste somewhere in its own ```copy fenced block, which shows as a field with a Copy button.')
  await relayToAgents(item.id, lines.join('\n'))
}

export const closeNotice = ({ id, author, message }) => `[Board ${id} closed by ${author}]: ${message.replace(/\.$/, '') || 'no message'}. No reply needed.`

export const relayToAgents = async (itemId, text) => {
  if (IS_LOG_ONLY) return console.log(new Date().toISOString(), `alert (log only, not queued)\n${text}`)
  await queueAlert(itemId, text)
  deliverPending()
}

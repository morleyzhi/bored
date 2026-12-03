import pg from 'pg'
import { CONFIG } from './config.mjs'
import { getComment } from './db.mjs'
import { macNotification, notifyAgentReply } from './notify.mjs'

const CHANNEL = 'board_changes'
const RECONNECT_MS = 2000
const HEARTBEAT_MS = 25000
const FRESH_MS = 60 * 1000
const BANNER_WITHOUT_TAB_MS = 2000
const waitingBanners = new Map()
const tabs = new Set()

export const openEventStream = (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
  res.write('retry: 2000\n\n')
  tabs.add(res)
  res.on('close', () => tabs.delete(res))
}

const writeToTabs = (text) => {
  for (const tab of tabs) {
    if (tab.destroyed || tab.writableEnded) tabs.delete(tab)
    else tab.write(text)
  }
}
const push = (change) => writeToTabs(`data: ${JSON.stringify(change)}\n\n`)

const notifyOwner = async ({ commentId }) => {
  const found = await getComment(commentId)
  const isFresh = found && Date.now() - new Date(found.comment.created) < FRESH_MS
  if (!isFresh) return
  if (CONFIG.isQuiet) return console.log(new Date().toISOString(), `banner (log only) ${found.item.id}: ${found.comment.body.slice(0, 60)}`)
  await notifyAgentReply(found)
}

const announcePairing = ({ pairingId }) => {
  const text = `Browser pairing ${pairingId} can now approve. If it wasn't you, run bin/board-pair --revoke ${pairingId}.`
  if (CONFIG.isQuiet) return console.log(new Date().toISOString(), `banner (log only) ${text}`)
  macNotification({ title: 'A browser was paired', body: text, itemId: '' })
}

const onChange = (change) => {
  if (change.table === 'board_pairings') return announcePairing(change)
  push(change)
  const isAgentReply = change.table === 'board_comments' && change.op === 'INSERT' && change.author !== CONFIG.owner
  if (!isAgentReply) return
  const fire = () => {
    waitingBanners.delete(change.commentId)
    notifyOwner(change).catch((error) => console.error('agent reply notification failed:', error.message))
  }
  waitingBanners.set(change.commentId, { fire, timer: setTimeout(fire, tabs.size ? BANNER_WITHOUT_TAB_MS : 0) })
}

export const markRendered = (commentId) => {
  const banner = waitingBanners.get(Number(commentId))
  if (!banner) return { fired: false }
  clearTimeout(banner.timer)
  banner.fire()
  return { fired: true }
}

const createListener = () => new pg.Client({ connectionString: CONFIG.databaseUrl })
const ignore = () => {}

export const listenForChanges = async ({ createClient = createListener, retryMs = RECONNECT_MS } = {}) => {
  const client = createClient()
  let isReconnecting = false
  const reconnect = (reason) => {
    if (isReconnecting) return
    isReconnecting = true
    console.error(`change listener ${reason}; reconnecting`)
    client.removeAllListeners()
    client.on('error', ignore)
    client.end().catch(ignore)
    setTimeout(() => listenForChanges({ createClient, retryMs }), retryMs)
  }
  client.on('error', (error) => reconnect(`lost its connection: ${error.message}`))
  client.on('end', () => reconnect('connection ended'))
  client.on('notification', ({ payload }) => onChange(JSON.parse(payload)))
  try {
    await client.connect()
    await client.query(`listen ${CHANNEL}`)
    push({ table: 'reconnected' })
  } catch (error) {
    reconnect(`could not connect: ${error.message}`)
  }
}

setInterval(() => {
  writeToTabs(': ping\n\n')
}, HEARTBEAT_MS).unref()

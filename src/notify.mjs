import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { delimiter, join } from 'node:path'
import { CONFIG, ROOT } from './config.mjs'

const BOARD_URL = `http://127.0.0.1:${CONFIG.port}`
const APP_NAME = 'Bored'
const OSASCRIPT_BANNER = 'on run argv\ndisplay notification (item 3 of argv) with title (item 1 of argv) subtitle (item 2 of argv)\nend run'

const findOnPath = (name) =>
  CONFIG.path.split(delimiter).map((dir) => join(dir, name)).find((path) => existsSync(path))

const run = (file, args) => new Promise((done) => execFile(file, args, (error) => done(error?.message)))

const notAFlag = (text) => text.replace(/^-/, '\u2022')
export const terminalNotifierArgs = ({ title, body, itemId }) =>
  ['-title', APP_NAME, '-subtitle', notAFlag(title), '-message', notAFlag(body), '-open', `${BOARD_URL}/#${encodeURIComponent(itemId)}`, '-group', `board-${itemId}`]

export const macNotification = ({ title, body, itemId }) => {
  if (CONFIG.notifier !== 'mac') return
  const notifier = findOnPath('terminal-notifier')
  if (!notifier) return run('/usr/bin/osascript', ['-e', OSASCRIPT_BANNER, APP_NAME, title, body])
  return run(notifier, terminalNotifierArgs({ title, body, itemId }))
}

const runReplyHook = ({ item, comment }) => {
  if (!CONFIG.replyHook) return
  const child = spawn('/bin/sh', ['-c', CONFIG.replyHook], { cwd: ROOT, stdio: ['pipe', 'ignore', 'inherit'] })
  child.on('error', (error) => console.error('reply hook failed:', error.message))
  child.stdin.end(JSON.stringify({ itemId: item.id, title: item.title, author: comment.author, body: comment.body }))
}

export const notifyAgentReply = async ({ item, comment }) => {
  const title = `${item.id} ${item.title}`
  const [macError] = await Promise.all([macNotification({ title, body: comment.body.slice(0, 120), itemId: item.id }), runReplyHook({ item, comment })])
  if (macError) console.error('mac notification failed:', macError)
}

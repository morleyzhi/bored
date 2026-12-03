import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { delimiter, join } from 'node:path'
import { CONFIG, ROOT } from './config.mjs'

const BOARD_URL = `http://127.0.0.1:${CONFIG.port}`
const APP_NAME = 'Bored'

const findOnPath = (name, path) => (path ?? '').split(delimiter).map((dir) => join(dir, name)).find((file) => existsSync(file))

const run = (file, args) => new Promise((done) => execFile(file, args, (error) => done(error?.message)))

const notAFlag = (text) => text.replace(/^-/, '\u2022')
export const plainText = (markdown) => markdown
  .replace(/^```.*$/gm, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S+/g, '')
  .replace(/(\*\*|__)(.+?)\1/g, '$2')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, '• ')
  .replace(/^\s*(?:#+|>)\s*/gm, '')
  .replace(/\s+/g, ' ')
  .trim()
export const terminalNotifierArgs = ({ title, body, itemId }) =>
  ['-title', APP_NAME, '-subtitle', notAFlag(title), '-message', notAFlag(body), '-open', `${BOARD_URL}/#${encodeURIComponent(itemId)}`, '-group', `board-${itemId}`]

export const notificationCommand = ({ title, body, itemId, path = CONFIG.path }) => {
  const notifier = findOnPath('terminal-notifier', path)
  return notifier ? [notifier, terminalNotifierArgs({ title, body, itemId })] : null
}

export const macNotification = async (message) => {
  if (CONFIG.notifier !== 'mac') return null
  const command = notificationCommand(message)
  return command ? run(...command) : null
}

const runReplyHook = ({ item, comment }) => {
  if (!CONFIG.replyHook) return
  const child = spawn('/bin/sh', ['-c', CONFIG.replyHook], { cwd: ROOT, stdio: ['pipe', 'ignore', 'inherit'] })
  child.on('error', (error) => console.error('reply hook failed:', error.message))
  child.stdin.end(JSON.stringify({ itemId: item.id, title: item.title, author: comment.author, body: comment.body }))
}

export const notifyAgentReply = async ({ item, comment }) => {
  const title = `${item.id} ${item.title}`
  const [macError] = await Promise.all([macNotification({ title, body: plainText(comment.body).slice(0, 120), itemId: item.id }), runReplyHook({ item, comment })])
  if (macError) console.error('mac notification failed:', macError)
}

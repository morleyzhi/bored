import { createServer } from 'node:http'
import { open, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { alertAgents, closeNotice, deliverPending, relayToAgents } from './alerts.mjs'
import { CONFIG } from './config.mjs'
import { COOKIE, ConflictError, cookieValue, decide, ForbiddenError, isEnabled, pairingFromCookie, redeemPairCode, requestsForItem } from './approvals.mjs'
import { listenForChanges, markRendered, openEventStream } from './events.mjs'
import { LIMITS } from './limits.mjs'
import { IMAGE_TYPES, readImage, saveImageFile } from './images.mjs'
import { LOCAL_IMAGE_TYPES, MissingImageError, resolveLocalImage } from './localImages.mjs'
import { addComment, addImage, closeItem, attachImages, createItem, getImage, getItem, InputError, listItems, migrate, updateItem } from './db.mjs'

const PORT = CONFIG.port
const HOST = '127.0.0.1'
const AUTHOR = CONFIG.owner
const PUBLIC = join(import.meta.dirname, '..', 'public')
const FILES = Object.fromEntries(['app.js', 'components.js', 'gallery.js', 'style.css', 'components.html'].map((file) => [`/${file}`, file]))
FILES['/'] = 'index.html'
FILES['/components'] = 'components.html'
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css' }
const PAGE_HEADERS = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: https: http:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const MAX_JSON_BYTES = 5 * 1024 * 1024
class TooLargeError extends Error {}
const readJson = async (req) => {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new InputError('Send JSON')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_JSON_BYTES) throw new TooLargeError(`Requests must be ${MAX_JSON_BYTES / 1024 / 1024} MB or smaller`)
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

const ALLOWED_HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`]
const ALLOWED_ORIGINS = ALLOWED_HOSTS.map((host) => `http://${host}`)
const READ_METHODS = ['GET', 'HEAD']
const checkHost = (req) => {
  if (!ALLOWED_HOSTS.includes(req.headers.host)) throw new ForbiddenError(`Open the board at http://${HOST}:${PORT}`)
}
const checkOrigin = (req) => {
  if (!ALLOWED_ORIGINS.includes(req.headers.origin)) throw new ForbiddenError('Changes only come from the board page')
}

const pairingCookie = (value) => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api/approvals; Max-Age=31536000`
const EXPIRED_API_COOKIE = `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0`

const approvalState = async (req, res) => {
  const isPaired = Boolean(await pairingFromCookie(req.headers.cookie))
  if (isPaired) res.setHeader('set-cookie', [pairingCookie(cookieValue(req.headers.cookie)), EXPIRED_API_COOKIE])
  return { isEnabled: await isEnabled(), isPaired }
}

const pairBrowser = async (req, res) => {
  checkOrigin(req)
  const { code } = await readJson(req)
  const { cookie } = await redeemPairCode({ code, userAgent: req.headers['user-agent'] })
  res.setHeader('set-cookie', pairingCookie(cookie))
  send(res, 200, { isPaired: true })
}

const decideRequest = async (req, requestId) => {
  if (!(await isEnabled())) throw new ForbiddenError('Approvals are turned off')
  checkOrigin(req)
  const pairingId = await pairingFromCookie(req.headers.cookie)
  if (!pairingId) throw new ForbiddenError('This browser is not paired. Run bin/board-pair and enter the code.')
  const { decision } = await readJson(req)
  const result = await decide({ requestId, decision, pairingId })
  const verdict = result.decision === 'approve' ? 'verified' : 'declined'
  await relayToAgents(result.item_id, `[Board approval ${verdict}] ${result.action} ${result.target} id=${result.approvalId}\nTask ${result.item_id}. Run ${join(import.meta.dirname, '..', 'bin', 'board-approval-check')} ${result.approvalId} before acting: it prints the stored record and marks it used.`)
  return { status: result.decision === 'approve' ? 'approved' : 'declined', approvalId: result.approvalId, isMovedToWork: result.isMovedToWork }
}

const imageList = (paths) => (paths.length ? `\nImages (one file path per line):\n${paths.join('\n')}` : '')

const sendImage = async (res, id) => {
  const image = await getImage(id)
  if (!image) return send(res, 404, { error: 'No such image' })
  const file = await open(image.path).catch(() => null)
  if (!file) return send(res, 404, { error: 'The image file is missing' })
  const type = IMAGE_TYPES.includes(image.type) ? image.type : 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'private, max-age=31536000, immutable' })
  file.createReadStream().pipe(res)
}

const sendLocalImage = async (res, requested) => {
  const real = await resolveLocalImage(requested).catch((error) => (error instanceof MissingImageError ? null : Promise.reject(error)))
  if (!real) return send(res, 404, { error: 'No such image' })
  const file = await open(real).catch(() => null)
  if (!file) return send(res, 404, { error: 'No such image' })
  res.writeHead(200, { 'content-type': LOCAL_IMAGE_TYPES[extname(real).toLowerCase()], 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'private, max-age=60' })
  file.createReadStream().pipe(res)
}

const routes = [
  ['GET', /^\/api\/limits$/, () => ({ ...LIMITS, owner: CONFIG.owner, prUrl: CONFIG.prUrl })],
  ['POST', /^\/api\/rendered$/, (body) => markRendered(body.commentId)],
  ['GET', /^\/api\/items$/, () => listItems()],
  ['GET', /^\/api\/items\/([\w.-]+)$/, async (_, [id]) => {
    const found = await getItem(id)
    if (!found) throw new InputError(`No task ${id}`)
    return { ...found, requests: await requestsForItem(id) }
  }],
  ['POST', /^\/api\/items$/, async (body) => {
    const item = await createItem({ ask: body.ask, author: AUTHOR })
    const imagePaths = await attachImages({ itemId: item.id, imageIds: body.imageIds })
    await alertAgents({ item, what: `created a new task. The ask, in full:\n${item.ask}${imageList(imagePaths)}`, isNewTask: true })
    return item
  }],
  ['PATCH', /^\/api\/items\/([\w.-]+)$/, async (body, [id]) => {
    const { item, changed } = await updateItem(id, body)
    if (changed.length) await alertAgents({ item, what: `changed ${changed.join(', ')}` })
    return item
  }],
  ['POST', /^\/api\/items\/([\w.-]+)\/close$/, async (body, [id]) => {
    const { item, message, notify } = await closeItem({ itemId: id, message: body.message, author: AUTHOR })
    if (notify) await relayToAgents(id, closeNotice({ id, author: AUTHOR, message }))
    return item
  }],
  ['POST', /^\/api\/items\/([\w.-]+)\/comments$/, async (body, [id]) => {
    const comment = await addComment({ itemId: id, author: AUTHOR, body: body.body, hasImages: Boolean(body.imageIds?.length) })
    const imagePaths = await attachImages({ itemId: id, commentId: comment.id, imageIds: body.imageIds })
    const { item } = await getItem(id)
    const text = `${comment.body}${imageList(imagePaths)}`
    const what = item.state === 'you'
      ? `answered (the task is still in Needs you; move it back with \`${join(import.meta.dirname, '..', 'bin', 'board-set')} ${id} --state work\`):\n${text}`
      : `commented:\n${text}`
    await alertAgents({ item, what })
    return comment
  }],
]

const handle = async (req, res) => {
  checkHost(req)
  if (!READ_METHODS.includes(req.method)) checkOrigin(req)
  const url = new URL(req.url, `http://${HOST}`)
  const path = url.pathname
  if (req.method === 'GET' && FILES[path]) {
    const file = FILES[path]
    res.writeHead(200, { ...PAGE_HEADERS, 'content-type': TYPES[file.split('.').pop()] })
    return res.end(await readFile(join(PUBLIC, file)))
  }
  if (req.method === 'GET' && path === '/api/events') return openEventStream(req, res)
  if (req.method === 'GET' && path === '/api/approvals/state') return send(res, 200, await approvalState(req, res))
  if (req.method === 'POST' && path === '/api/pair') return pairBrowser(req, res)
  const decisionMatch = path.match(/^\/api\/approvals\/(\d{1,9})$/)
  if (req.method === 'POST' && decisionMatch) return send(res, 200, await decideRequest(req, Number(decisionMatch[1])))
  if (req.method === 'GET' && path === '/api/local-image') return sendLocalImage(res, url.searchParams.get('path'))
  const imageMatch = path.match(/^\/api\/images\/(\d{1,9})$/)
  if (req.method === 'GET' && imageMatch) return sendImage(res, imageMatch[1])
  if (req.method === 'POST' && path === '/api/images') {
    const image = await readImage(req)
    return send(res, 200, await addImage({ path: await saveImageFile(image), type: image.type, bytes: image.bytes.length }))
  }
  for (const [method, pattern, run] of routes) {
    const match = req.method === method && path.match(pattern)
    if (!match) continue
    const body = method === 'GET' ? null : await readJson(req)
    return send(res, 200, await run(body, match.slice(1)))
  }
  send(res, 404, { error: 'Not found' })
}

await migrate()
createServer((req, res) =>
  handle(req, res).catch((error) => {
    const isInput = error instanceof InputError || error instanceof SyntaxError
    const status = error instanceof ForbiddenError ? 403 : error instanceof ConflictError ? 409 : error instanceof TooLargeError ? 413 : isInput ? 400 : 500
    if (status === 500) console.error(error)
    send(res, status, { error: error.message })
  }),
).listen(PORT, HOST, () => console.log(`Bored on http://${HOST}:${PORT}`))
deliverPending()
listenForChanges()

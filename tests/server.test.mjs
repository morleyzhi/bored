import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.BORED_TEST_URL
if (!BASE) throw new Error('Run the tests with scripts/test.sh')
const { hostname, port } = new URL(BASE)

const send = ({ method = 'GET', path, headers = {}, chunks = [] }) => new Promise((done, fail) => {
  const req = request({ hostname, port, method, path, headers }, (res) => {
    let body = ''
    res.setEncoding('utf8')
    res.on('data', (chunk) => (body += chunk))
    res.on('end', () => done({ status: res.statusCode, headers: res.headers, body }))
  })
  req.on('error', fail)
  const writeNext = (index) => {
    if (index === chunks.length) return req.end()
    req.write(chunks[index])
    setTimeout(() => writeNext(index + 1), 20)
  }
  writeNext(0)
})
const json = (value) => [Buffer.from(JSON.stringify(value))]
const NEW_TASK = { method: 'POST', path: '/api/items', headers: { 'content-type': 'application/json', origin: BASE } }

test('a request for another host name gets 403', async () => {
  assert.equal((await send({ path: '/api/items', headers: { host: `attacker.example:${port}` } })).status, 403)
})

test('a change from another origin gets 403', async () => {
  assert.equal((await send({ ...NEW_TASK, headers: { ...NEW_TASK.headers, origin: 'http://attacker.example' }, chunks: json({ ask: 'x' }) })).status, 403)
})

test('a change with no origin gets 403', async () => {
  const headers = { 'content-type': 'application/json' }
  assert.equal((await send({ ...NEW_TASK, headers, chunks: json({ ask: 'x' }) })).status, 403)
})

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const uploadPng = async () => JSON.parse((await send({ method: 'POST', path: '/api/images', headers: { 'content-type': 'image/png', origin: BASE }, chunks: [PNG] })).body).id

test('images are served with nosniff and a policy that runs nothing', async () => {
  const { headers } = await send({ path: `/api/images/${await uploadPng()}` })
  assert.equal(headers['x-content-type-options'], 'nosniff')
  assert.match(headers['content-security-policy'] ?? '', /default-src 'none'/)
})

test('a JSON body over the limit gets 413', async () => {
  const { status } = await send({ ...NEW_TASK, chunks: json({ ask: 'x'.repeat(6 * 1024 * 1024) }) })
  assert.equal(status, 413)
})

test('board-split refuses to write as the owner', () => {
  const result = spawnSync(join(import.meta.dirname, '..', 'bin', 'board-split'), ['M1', 'A subtask', '--as', 'owner'], { encoding: 'utf8', env: process.env })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /--as owner is not allowed/)
})

test('a character split across two body chunks arrives whole', async () => {
  const body = Buffer.from(JSON.stringify({ ask: 'Smile 😀 please' }))
  const splitAt = body.indexOf(Buffer.from('😀')) + 2
  const { body: response } = await send({ ...NEW_TASK, chunks: [body.subarray(0, splitAt), body.subarray(splitAt)] })
  assert.equal(JSON.parse(response).ask, 'Smile 😀 please')
})

const BIG_ID = '99999999999'
const BIN = join(import.meta.dirname, '..', 'bin')

test('an image id past the database integer range gets 404', async () => {
  assert.equal((await send({ path: `/api/images/${BIG_ID}` })).status, 404)
})

test('a pairing cookie with an id past the database integer range reads as unpaired', async () => {
  const { status, body } = await send({ path: '/api/approvals/state', headers: { cookie: `board_pairing=${BIG_ID}.secret` } })
  assert.equal(status, 200)
  assert.equal(JSON.parse(body).isPaired, false)
})

test('board-pair --revoke with an id that is not a number prints the usage', () => {
  const result = spawnSync(join(BIN, 'board-pair'), ['--revoke', 'abc'], { encoding: 'utf8', env: process.env })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /usage: board-pair/)
})

test('migrations skip files that are not .sql', () => {
  const stray = join(import.meta.dirname, '..', 'migrations', '.DS_Store')
  writeFileSync(stray, 'not sql')
  try {
    const migrate = "const { migrate, pool } = await import('./src/db.mjs'); await migrate(); await pool.end()"
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', migrate], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8', env: process.env })
    assert.equal(result.status, 0, result.stderr)
  } finally {
    rmSync(stray)
  }
})

test('the local image route refuses a file outside the allowed folders', async () => {
  assert.equal((await send({ path: `/api/local-image?path=${encodeURIComponent('/etc/passwd')}` })).status, 403)
})

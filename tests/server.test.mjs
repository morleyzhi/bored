import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'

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

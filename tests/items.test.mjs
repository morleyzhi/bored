import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const BASE = process.env.BORED_TEST_URL
const DATABASE_URL = process.env.BORED_DATABASE_URL ?? ''
if (!BASE || !DATABASE_URL.endsWith('/bored_test')) throw new Error('Run the tests with scripts/test.sh, which uses the bored_test database')
const db = new pg.Client({ connectionString: DATABASE_URL })
await db.connect()
after(() => db.end())

const newTask = (ask) => fetch(`${BASE}/api/items`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ ask }) })
const split = (parentId) => spawnSync(join(import.meta.dirname, '..', 'bin', 'board-split'), [parentId, 'Subtask', '--as', 'test-agent'], { encoding: 'utf8', env: process.env }).stdout.split(' ')[0]

test('tasks created at the same time get different ids', async () => {
  const responses = await Promise.all(Array.from({ length: 10 }, (_, index) => newTask(`Parallel task ${index}`)))
  assert.deepEqual(responses.map((res) => res.status), Array(10).fill(200))
  const ids = await Promise.all(responses.map(async (res) => (await res.json()).id))
  assert.equal(new Set(ids).size, 10)
})

test('a subtask after a deleted subtask takes the next number', async () => {
  const parent = (await (await newTask('Parent with a deleted subtask')).json()).id
  const first = split(parent)
  split(parent)
  await db.query('delete from board_items where id = $1', [first])
  assert.equal(split(parent), `${parent}.3`)
})

test('grandchildren do not count toward a subtask number', async () => {
  const parent = (await (await newTask('Parent with a grandchild')).json()).id
  split(split(parent))
  assert.equal(split(parent), `${parent}.2`)
})

test('an image whose file is missing gets 404 without a long cache', async () => {
  const { rows: [image] } = await db.query("insert into board_images (path, type, bytes) values ('/nonexistent/missing.png', 'image/png', 10) returning id")
  const res = await fetch(`${BASE}/api/images/${image.id}`)
  assert.equal(res.status, 404)
  assert.doesNotMatch(res.headers.get('cache-control') ?? '', /immutable/)
})

const SERVER_LOG = join(import.meta.dirname, '..', 'logs', 'test-server.log')
const closeTask = (id, body) => fetch(`${BASE}/api/items/${id}/close`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(body) })
const closeNotices = (id) => readFileSync(SERVER_LOG, 'utf8').split('\n').filter((line) => line.startsWith(`[Board ${id} closed by owner]`))
const heldTask = async (ask) => {
  const { id } = await (await newTask(ask)).json()
  await db.query("update board_items set holder = 'test-agent' where id = $1", [id])
  return id
}

test('closing a task marks it done with no holder', async () => {
  const id = await heldTask('Task to close')
  assert.equal((await closeTask(id, {})).status, 200)
  const { rows: [item] } = await db.query('select state, holder, done_at from board_items where id = $1', [id])
  assert.deepEqual([item.state, item.holder, Boolean(item.done_at)], ['done', null, true])
})

test('closing a task posts the message in its thread', async () => {
  const id = await heldTask('Task to close with a message')
  await closeTask(id, { message: 'Not needed any more' })
  const { rows: comments } = await db.query('select author, body from board_comments where item_id = $1', [id])
  assert.deepEqual(comments, [{ author: 'owner', body: 'Closed by owner: Not needed any more' }])
})

test('closing a held task sends the holder one short notice', async () => {
  const id = await heldTask('Task to close with a notice')
  await closeTask(id, { message: 'Done elsewhere.' })
  await new Promise((done) => setTimeout(done, 200))
  assert.deepEqual(closeNotices(id), [`[Board ${id} closed by owner]: Done elsewhere. No reply needed.`])
})

test('closing without a message sends a one-line notice', async () => {
  const id = await heldTask('Task to close quietly')
  await closeTask(id, {})
  await new Promise((done) => setTimeout(done, 200))
  assert.deepEqual(closeNotices(id), [`[Board ${id} closed by owner]: no message. No reply needed.`])
})

test('closing a task with no holder and no agent replies sends no notice', async () => {
  const { id } = await (await newTask('Unheld task to close')).json()
  await closeTask(id, { message: 'Cancel' })
  await new Promise((done) => setTimeout(done, 200))
  assert.deepEqual(closeNotices(id), [])
})

test('closing a task with no holder notifies the last agent that replied', async () => {
  const { id } = await (await newTask('Unheld task an agent replied on')).json()
  await db.query("insert into board_comments (item_id, author, body) values ($1, 'reply-agent', 'On it')", [id])
  await closeTask(id, {})
  await new Promise((done) => setTimeout(done, 200))
  assert.equal(closeNotices(id).length, 1)
})

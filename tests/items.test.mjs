import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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

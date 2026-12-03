import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { toImpact, toPriority } from '../src/levels.mjs'

const BASE = process.env.BORED_TEST_URL
const DATABASE_URL = process.env.BORED_DATABASE_URL ?? ''
if (!BASE || !DATABASE_URL.endsWith('/bored_test')) throw new Error('Run the tests with scripts/test.sh, which uses the bored_test database')
const db = new pg.Client({ connectionString: DATABASE_URL })
await db.connect()
after(() => db.end())

const api = (path, { method = 'GET', body } = {}) =>
  fetch(`${BASE}/api${path}`, { method, headers: { 'content-type': 'application/json', origin: BASE }, body: body && JSON.stringify(body) })

test('priority names are read in any case', () => {
  assert.deepEqual(['Critical', 'HIGH', 'medium', ' low '].map(toPriority), ['critical', 'high', 'medium', 'low'])
})

test('old priority numbers map to names', () => {
  assert.deepEqual([0, '1', 2, '3', 4, 5, 9].map(toPriority), ['critical', 'critical', 'high', 'medium', 'low', 'low', 'low'])
})

test('a priority that is neither a name nor a whole number from 0 to 9 is refused', () => {
  for (const value of ['urgent', 1.5, true, '10', '-1']) assert.throws(() => toPriority(value), /Priority must be one of Critical, High, Medium, Low/, String(value))
})

test('old impact numbers map to names', () => {
  assert.deepEqual([0, 3, 3.5, 4, 6, 6.5, 7, '10'].map(toImpact), ['low', 'low', 'low', 'medium', 'medium', 'medium', 'high', 'high'])
})

test('an impact that is neither a name nor a number from 0 to 10 is refused', () => {
  for (const value of ['critical', true, 11, '-2']) assert.throws(() => toImpact(value), /Impact must be one of High, Medium, Low/, String(value))
})

test('the migration maps stored numbers to names and keeps nulls', async () => {
  await db.query('drop schema if exists levels_test cascade; create schema levels_test')
  await db.query('create table levels_test.board_items (id text, priority int, impact numeric)')
  await db.query("insert into levels_test.board_items values ('a', 0, 10), ('b', 1, 7), ('c', 2, 6), ('d', 3, 4), ('e', 4, 3), ('f', 5, 0), ('g', 9, null), ('h', null, 6.5)")
  await db.query('set search_path = levels_test, public')
  await db.query(readFileSync(join(import.meta.dirname, '..', 'migrations', '009_levels.sql'), 'utf8'))
  const { rows } = await db.query('select id, priority::text, impact::text from levels_test.board_items order by id')
  await db.query('reset search_path; drop schema levels_test cascade')
  assert.deepEqual(rows.map((row) => [row.id, row.priority, row.impact]), [
    ['a', 'critical', 'high'], ['b', 'critical', 'high'], ['c', 'high', 'medium'], ['d', 'medium', 'medium'],
    ['e', 'low', 'low'], ['f', 'low', 'low'], ['g', 'low', null], ['h', null, 'medium'],
  ])
})

test('the board lists critical tasks first and unprioritized tasks last', async () => {
  const levels = ['low', null, 'critical', 'medium', 'high']
  const ids = []
  for (const priority of levels) {
    const { id } = await (await api('/items', { method: 'POST', body: { ask: `Sort test ${priority}` } })).json()
    if (priority) assert.equal((await api(`/items/${id}`, { method: 'PATCH', body: { priority } })).status, 200)
    ids.push(id)
  }
  const { items } = await (await api('/items')).json()
  const order = items.filter((item) => ids.includes(item.id)).map((item) => item.priority)
  assert.deepEqual(order, ['critical', 'high', 'medium', 'low', null])
})

test('the API stores an old priority number as its name', async () => {
  const { id } = await (await api('/items', { method: 'POST', body: { ask: 'Number priority test' } })).json()
  const res = await api(`/items/${id}`, { method: 'PATCH', body: { priority: 2, impact: '8' } })
  const item = await res.json()
  assert.deepEqual([item.priority, item.impact], ['high', 'high'])
})

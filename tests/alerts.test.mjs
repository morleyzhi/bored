import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'

const DATABASE_URL = process.env.BORED_DATABASE_URL ?? ''
if (!DATABASE_URL.endsWith('/bored_test')) throw new Error('Run the tests with scripts/test.sh, which uses the bored_test database')
const ROOT = join(import.meta.dirname, '..')
const db = new pg.Client({ connectionString: DATABASE_URL })
await db.connect()

const fakeRelay = () => {
  const dir = mkdtempSync(join(tmpdir(), 'bored-relay-'))
  const log = join(dir, 'sent.log')
  const bin = join(dir, 'relay')
  writeFileSync(bin, `#!/bin/sh\nsleep "\${FAKE_RELAY_SECONDS:-1}"\ncat | tr '\\n' ' ' >> "${log}"\necho >> "${log}"\n`)
  chmodSync(bin, 0o755)
  return { bin, sends: (token) => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((line) => line.includes(token)).length : 0) }
}

const inProcessRelay = fakeRelay()
process.env.BORED_RELAY_COMMAND = inProcessRelay.bin
process.env.BORED_ALERTS = ''
const alerts = await import('../src/alerts.mjs')
const { pool } = await import('../src/db.mjs')
after(async () => {
  await db.end()
  await pool.end()
})
const queue = async (token) => {
  await db.query("insert into board_items (id, kind, state, title) values ('ALERTTEST', 'task', 'work', 'Alert test') on conflict (id) do nothing")
  await db.query('insert into board_alerts (item_id, message) values ($1, $2)', ['ALERTTEST', token])
}

const DELIVER_ONCE = "const { deliverPending } = await import('./src/alerts.mjs'); const { pool } = await import('./src/db.mjs'); await deliverPending(); await pool.end()"
const runDeliverer = (claudeBin) => new Promise((done) => {
  const env = { ...process.env, BORED_RELAY_COMMAND: claudeBin, BORED_ALERTS: '' }
  spawn(process.execPath, ['--input-type=module', '-e', DELIVER_ONCE], { cwd: ROOT, env, stdio: 'ignore' }).on('close', done)
})

test('two delivering processes send a queued alert once', async () => {
  const relay = fakeRelay()
  const token = `once-${Date.now()}`
  await queue(token)
  await Promise.all([runDeliverer(relay.bin), runDeliverer(relay.bin)])
  assert.equal(relay.sends(token), 1)
})

test('an alert queued during a delivery is sent in the same pass', async () => {
  const [first, second] = [`first-${Date.now()}`, `second-${Date.now()}`]
  await queue(first)
  const running = alerts.deliverPending()
  await new Promise((done) => setTimeout(done, 300))
  await queue(second)
  await Promise.all([running, alerts.deliverPending()])
  assert.equal(inProcessRelay.sends(second), 1)
})

test('a relay that hangs is killed after the timeout', { timeout: 5000 }, async () => {
  process.env.FAKE_RELAY_SECONDS = '30'
  const result = await alerts.relay('hello', { timeoutMs: 300 })
  delete process.env.FAKE_RELAY_SECONDS
  assert.notEqual(result.code, 0)
})

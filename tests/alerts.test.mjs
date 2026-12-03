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
const startDeliverer = (relayBin) =>
  spawn(process.execPath, ['--input-type=module', '-e', DELIVER_ONCE], {
    cwd: ROOT,
    env: { ...process.env, BORED_RELAY_COMMAND: relayBin, BORED_ALERTS: '' },
    stdio: 'ignore',
  })
const runDeliverer = (relayBin) => new Promise((done) => startDeliverer(relayBin).on('close', done))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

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

test('a server killed mid-relay leaves the alert marked delivered, so the next server does not send it again', async () => {
  const relay = fakeRelay()
  const token = `restart-${Date.now()}`
  await queue(token)
  const server = startDeliverer(relay.bin)
  await wait(400)
  server.kill('SIGKILL')
  await wait(2500)
  await db.query('update board_alerts set retry_at = now() - interval \'1 second\' where message = $1', [token])
  await runDeliverer(relay.bin)
  const { rows } = await db.query('select delivered_at from board_alerts where message = $1', [token])
  assert.ok(rows[0].delivered_at)
  assert.equal(relay.sends(token), 1)
})

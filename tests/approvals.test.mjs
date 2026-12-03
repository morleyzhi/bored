import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import pg from 'pg'
import { useApproval } from '../src/approvals.mjs'
import { pool } from '../src/db.mjs'

const BASE = process.env.BORED_TEST_URL
const DATABASE_URL = process.env.BORED_DATABASE_URL ?? ''
if (!BASE || !DATABASE_URL.endsWith('/bored_test')) throw new Error('Run the tests with scripts/test.sh, which uses the bored_test database')
const ORIGIN = BASE
const BIN = join(import.meta.dirname, '..', 'bin')
const db = new pg.Client({ connectionString: DATABASE_URL })
let itemId
let wasEnabled

const run = (name, args) => spawnSync(join(BIN, name), args, { encoding: 'utf8', env: process.env })
const post = (path, body, headers = {}) => {
  const sent = Object.entries({ origin: ORIGIN, 'content-type': 'application/json', ...headers }).filter(([, value]) => value !== undefined)
  return fetch(`${BASE}/api${path}`, { method: 'POST', headers: Object.fromEntries(sent), body: JSON.stringify(body) })
}
const setEnabled = (isOn) => db.query("update board_config set value = $1 where key = 'approvals_enabled'", [JSON.stringify(isOn)])
const approvalCount = async () => (await db.query('select count(*)::int as n from board_approvals')).rows[0].n
const requestFor = (out) => Number(out.match(/approval request (\d+)/)[1])
const pairCode = () => run('board-pair', []).stdout.match(/Pairing code: (\w+)/)[1]
const pairCookie = async () => {
  const res = await post('/pair', { code: pairCode() }, { origin: ORIGIN })
  assert.equal(res.status, 200)
  return res.headers.get('set-cookie').split(';')[0]
}
const newRequest = (target = 'app#123@abc1234') => requestFor(run('board-reply', ['--approve', 'post_review', '--target', target, itemId, 'Draft review is ready.', '--as', 'test-agent']).stdout)

const newTask = async () => (await (await post('/items', { ask: 'Decision test, delete me' })).json()).id
const requestOn = (taskId, extra = []) => requestFor(run('board-reply', [...extra, '--approve', 'post_review', '--target', 'app#123@abc1234', taskId, 'Draft review is ready.', '--as', 'test-agent']).stdout)
const taskRow = async (taskId) => (await db.query('select state, action, waiting_on from board_items where id = $1', [taskId])).rows[0]

before(async () => {
  await db.connect()
  wasEnabled = (await db.query("select value from board_config where key = 'approvals_enabled'")).rows[0].value
  itemId = (await (await post('/items', { ask: 'Approvals test, delete me' })).json()).id
})

after(async () => {
  await setEnabled(wasEnabled)
  await db.end()
  await pool.end()
})

test('board-reply rejects an action that is not in approvals.json', () => {
  const result = run('board-reply', ['--approve', 'merge_pr', '--target', 'app#1@abcdef1', itemId, 'x', '--as', 'test-agent'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /not an approvable action/)
})

test('board-reply rejects an action inherited from Object.prototype', () => {
  const result = run('board-reply', ['--approve', 'toString', '--target', 'anything at all', itemId, 'x', '--as', 'test-agent'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /not an approvable action/)
})

test('board-reply rejects a target that does not match the action', () => {
  const result = run('board-reply', ['--approve', 'post_review', '--target', 'app#123', itemId, 'x', '--as', 'test-agent'])
  assert.match(result.stderr, /must look like app#123@abc1234/)
})

test('board-reply refuses to write as the owner', () => {
  assert.match(run('board-reply', [itemId, 'Approved', '--as', 'owner']).stderr, /--as owner is not allowed/)
})

test('board-reply stores the request as the agent and records no approval', async () => {
  const before = await approvalCount()
  const id = newRequest()
  run('board-reply', [itemId, 'I approve this myself.', '--as', 'test-agent'])
  const { rows } = await db.query('select created_by, status from board_approval_requests where id = $1', [id])
  assert.deepEqual(rows[0], { created_by: 'test-agent', status: 'open' })
  assert.equal(await approvalCount(), before)
})

test('approve is refused while approvals are turned off, even from a paired browser', async () => {
  await setEnabled(false)
  const cookie = await pairCookie()
  const res = await post(`/approvals/${newRequest()}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  assert.equal(res.status, 403)
})

test('curl without the pairing cookie gets 403', async () => {
  await setEnabled(true)
  const out = execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'POST', '-H', 'content-type: application/json', '-H', `origin: ${ORIGIN}`,
    '-d', '{"decision":"approve"}', `${BASE}/api/approvals/${newRequest()}`], { encoding: 'utf8' })
  assert.equal(out, '403')
})

test('a forged cookie gets 403', async () => {
  await setEnabled(true)
  const res = await post(`/approvals/${newRequest()}`, { decision: 'approve' }, { origin: ORIGIN, cookie: 'board_pairing=1.not-the-secret' })
  assert.equal(res.status, 403)
})

test('a paired cookie from another origin or with no origin gets 403', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const id = newRequest()
  assert.equal((await post(`/approvals/${id}`, { decision: 'approve' }, { origin: 'http://evil.example', cookie })).status, 403)
  assert.equal((await post(`/approvals/${id}`, { decision: 'approve' }, { origin: undefined, cookie })).status, 403)
})

test('a pairing code works once', async () => {
  const code = pairCode()
  assert.equal((await post('/pair', { code }, { origin: ORIGIN })).status, 200)
  assert.equal((await post('/pair', { code }, { origin: ORIGIN })).status, 403)
})

test('a comment from a paired browser is only a comment', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const before = await approvalCount()
  assert.equal((await post(`/items/${itemId}/comments`, { body: 'Approve' }, { origin: ORIGIN, cookie })).status, 200)
  assert.equal(await approvalCount(), before)
})

test('a paired browser approves once, and the check marks the approval used', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const id = newRequest()
  const res = await post(`/approvals/${id}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  assert.equal(res.status, 200)
  const { approvalId } = await res.json()
  assert.equal((await post(`/approvals/${id}`, { decision: 'approve' }, { origin: ORIGIN, cookie })).status, 409)
  assert.equal((await post(`/approvals/${id}`, { decision: 'decline' }, { origin: ORIGIN, cookie })).status, 409)
  const first = run('board-approval-check', [String(approvalId)])
  assert.equal(first.status, 0)
  assert.match(first.stdout, /action post_review\ntarget app#123@abc1234/)
  assert.match(first.stdout, /unused, now marked used/)
  const second = run('board-approval-check', [String(approvalId)])
  assert.equal(second.status, 1)
  assert.match(second.stdout, /state used/)
})

test('a decline is recorded and cannot be used', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const res = await post(`/approvals/${newRequest()}`, { decision: 'decline' }, { origin: ORIGIN, cookie })
  const { approvalId } = await res.json()
  assert.equal(run('board-approval-check', [String(approvalId)]).status, 1)
})

test('a revoked pairing cannot approve', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  run('board-pair', ['--revoke', cookie.split('=')[1].split('.')[0]])
  assert.equal((await post(`/approvals/${newRequest()}`, { decision: 'approve' }, { origin: ORIGIN, cookie })).status, 403)
})

test('approval records cannot be deleted or rewritten', async () => {
  await assert.rejects(db.query('delete from board_approvals'), /never deleted/)
  await assert.rejects(db.query("update board_approvals set target = 'app#1@abcdef1'"), /only change once/)
})

const decidedRequest = async (decision) => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const requestId = requestOn(await newTask())
  await post(`/approvals/${requestId}`, { decision }, { origin: ORIGIN, cookie })
  return requestId
}

test('a declined approval cannot be marked used', async () => {
  const requestId = await decidedRequest('decline')
  await assert.rejects(db.query('update board_approvals set used_at = now() where request_id = $1', [requestId]), /only change once/)
})

test('an approval id cannot change', async () => {
  const requestId = await decidedRequest('approve')
  await assert.rejects(db.query('update board_approvals set id = id + 100000, used_at = now() where request_id = $1', [requestId]), /only change once/)
})

test('approval records cannot be truncated', async () => {
  await decidedRequest('decline')
  await assert.rejects(db.query('truncate board_approvals'), /never deleted/)
})

test('deciding the last open request moves the task to In progress', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const taskId = await newTask()
  const [first, second] = [requestOn(taskId), requestOn(taskId)]
  await post(`/approvals/${first}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  assert.equal((await taskRow(taskId)).state, 'you')
  const res = await post(`/approvals/${second}`, { decision: 'decline' }, { origin: ORIGIN, cookie })
  assert.equal((await res.json()).isMovedToWork, true)
  assert.deepEqual(await taskRow(taskId), { state: 'work', action: 'Declined', waiting_on: 'test-agent' })
})

test('an unanswered --ask keeps the task in Needs you after a decision', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const taskId = await newTask()
  const id = requestOn(taskId, ['--ask', '--action', 'Which repo?'])
  await post(`/approvals/${id}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  assert.equal((await taskRow(taskId)).state, 'you')
})

test('a later --ask brings a decided task back to Needs you without the waiting note', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const taskId = await newTask()
  await post(`/approvals/${requestOn(taskId)}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  run('board-reply', ['--ask', '--action', 'Post the second review too?', taskId, 'Posted.', '--as', 'test-agent'])
  assert.deepEqual(await taskRow(taskId), { state: 'you', action: 'Post the second review too?', waiting_on: null })
})

test('concurrent checks use an approval once', async () => {
  await setEnabled(true)
  const cookie = await pairCookie()
  const res = await post(`/approvals/${newRequest()}`, { decision: 'approve' }, { origin: ORIGIN, cookie })
  const { approvalId } = await res.json()
  const results = await Promise.all(Array.from({ length: 8 }, () => useApproval(approvalId)))
  assert.equal(results.filter((result) => result.isUsable).length, 1)
})

test('pages forbid framing and scripts from other origins', async () => {
  const policy = (await fetch(`${BASE}/`)).headers.get('content-security-policy') ?? ''
  assert.match(policy, /frame-ancestors 'none'/)
  assert.match(policy, /script-src 'self'/)
})

test('pairing sets the cookie only for approval routes', async () => {
  const res = await post('/pair', { code: pairCode() })
  assert.match(res.headers.get('set-cookie'), /Path=\/api\/approvals;/)
})

test('a paired browser moves its cookie from /api to approval routes', async () => {
  const cookie = await pairCookie()
  const res = await fetch(`${BASE}/api/approvals/state`, { headers: { cookie } })
  const cookies = res.headers.getSetCookie()
  assert.ok(cookies.some((line) => line.startsWith(`${cookie};`) && line.includes('Path=/api/approvals;')))
  assert.ok(cookies.some((line) => /Path=\/api;/.test(line) && /Max-Age=0/.test(line)))
})

test('--ask with --approve keeps the ask question on the card', async () => {
  const taskId = await newTask()
  requestOn(taskId, ['--ask', '--action', 'Which repo should I use?'])
  assert.equal((await taskRow(taskId)).action, 'Which repo should I use?')
})

test('an approval for a long repo name and a full SHA fits on the card', async () => {
  const taskId = await newTask()
  const target = `some-organization/some-repository#123@${'a'.repeat(40)}`
  const result = run('board-reply', ['--approve', 'post_review', '--target', target, taskId, 'Draft is ready.', '--as', 'test-agent'])
  assert.equal(result.status, 0, result.stderr)
})

test('board-reply with a flag missing its value prints the usage', () => {
  const result = run('board-reply', [itemId, 'Some text', '--as'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /^usage:/)
})

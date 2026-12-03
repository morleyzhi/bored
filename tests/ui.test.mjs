import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import pg from 'pg'
import { chromium } from 'playwright'

const BASE = process.env.BORED_TEST_URL
const DATABASE_URL = process.env.BORED_DATABASE_URL ?? ''
if (!BASE || !DATABASE_URL.endsWith('/bored_test')) throw new Error('Run the tests with scripts/test.sh, which uses the bored_test database')
const BIN = join(import.meta.dirname, '..', 'bin')
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const db = new pg.Client({ connectionString: DATABASE_URL })
const run = (name, args) => spawnSync(join(BIN, name), args, { encoding: 'utf8', env: process.env })
const newTask = async (ask) => (await (await fetch(`${BASE}/api/items`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ ask }) })).json()).id
let browser

before(async () => {
  await db.connect()
  browser = await chromium.launch()
})

after(async () => {
  await browser.close()
  await db.end()
})

const pastePngs = (page, count) => page.evaluate(({ base64, count }) => {
  const transfer = new DataTransfer()
  for (let index = 0; index < count; index += 1) transfer.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], `dot${index}.png`, { type: 'image/png' }))
  document.querySelector('#commentForm textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
}, { base64: PNG, count })

test('a failed decision keeps its error message on screen', async () => {
  const taskId = await newTask('Decision error test')
  run('board-reply', ['--approve', 'post_review', '--target', 'app#1@abcdef1', taskId, 'Approve to post.', '--as', 'test-agent'])
  const page = await browser.newPage()
  await page.route('**/api/approvals/state', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isEnabled: true, isPaired: true }) }))
  await page.route(/\/api\/approvals\/\d+$/, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'This browser is not paired.' }) }))
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.click('[data-decide$=":approve"]')
  await page.waitForTimeout(1000)
  assert.match(await page.textContent('#detailError'), /not paired/)
  await page.close()
})

test('an upload that fails after its chip was removed leaves the other images', async () => {
  const taskId = await newTask('Upload removal test')
  const page = await browser.newPage()
  let uploads = 0
  await page.route('**/api/images', async (route) => {
    uploads += 1
    if (uploads === 1) return route.continue()
    await new Promise((done) => setTimeout(done, 500))
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Upload failed' }) })
  })
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('#commentForm textarea')
  await pastePngs(page, 2)
  await page.waitForSelector('[data-remove-image="1"]')
  await page.click('[data-remove-image="1"]')
  await page.waitForTimeout(1000)
  assert.equal(await page.locator('#commentForm .c-attachment').count(), 1)
  await page.close()
})

test('a malformed address hash does not break the page', async () => {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${BASE}/#%E0%A4%A`, { waitUntil: 'networkidle' })
  assert.deepEqual(errors, [])
  await page.close()
})

test('an agent reply leaves a title being edited focused and unsaved', async () => {
  const taskId = await newTask('Title edit test')
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.fill('[data-edit="title"]', 'Half-typed title')
  run('board-reply', [taskId, 'An agent reply.', '--as', 'test-agent'])
  await page.waitForTimeout(1500)
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.edit), 'title')
  assert.equal((await db.query('select title from board_items where id = $1', [taskId])).rows[0].title, 'Title edit test')
  await page.close()
})

test('a comment typed while its task is closed and another task is created lands on the open task', async () => {
  const openTask = await newTask('Task that gets closed while open')
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${openTask}`, { waitUntil: 'networkidle' })
  await page.click('#commentForm textarea')
  await page.keyboard.type('Seems like this should be closed?')
  await db.query("update board_items set state = 'done', impact = 'low', done_at = current_date - 30, updated = now() where id = $1", [openTask])
  const otherTask = await newTask('Task created while the other is open')
  await page.waitForTimeout(1000)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1000)
  const { rows } = await db.query("select item_id from board_comments where body = 'Seems like this should be closed?'")
  assert.deepEqual(rows.map((row) => row.item_id), [openTask])
  assert.notEqual(otherTask, openTask)
  await page.close()
})

test('a click on a card that just moved under the pointer does not open it', async () => {
  await db.query("update board_items set priority = null where priority = 'critical'")
  await newTask('Card under the pointer')
  const page = await browser.newPage()
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  const box = await page.locator('.c-card--recent').first().boundingBox()
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  const cardAt = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-open]')?.dataset.open, [x, y])
  const before = await cardAt()
  const movedIn = await newTask('Card that moves under the pointer')
  await fetch(`${BASE}/api/items/${movedIn}`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ priority: 'critical' }) })
  await page.waitForFunction(([x, y, before]) => document.elementFromPoint(x, y)?.closest('[data-open]')?.dataset.open !== before, [x, y, before])
  assert.equal(await cardAt(), movedIn)
  await page.mouse.click(x, y)
  await page.waitForTimeout(300)
  assert.notEqual(await page.evaluate(() => location.hash.slice(1)), movedIn)
  await page.close()
})

const LONG_ASK = Array.from({ length: 40 }, (_, index) => `Line ${index + 1} of a long ask`).join('\n')
const askBox = '.c-fieldlist .c-more'
const openLongAsk = async () => {
  const taskId = await newTask(LONG_ASK)
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector(askBox)
  return { taskId, page, toggle: page.locator(`${askBox} [data-more-toggle]`).first() }
}

test('a long ask is cut to about 10 lines with a Show more button', async () => {
  const { page, toggle } = await openLongAsk()
  assert.equal(await toggle.textContent(), 'Show more')
  assert.ok(await toggle.isVisible())
  const height = await page.locator(`${askBox} .c-more__body`).first().evaluate((body) => body.clientHeight / parseFloat(getComputedStyle(body).lineHeight))
  assert.ok(height > 9 && height < 11, `shows ${height} lines`)
  await page.close()
})

test('a short field has no Show more button', async () => {
  const taskId = await newTask('A short ask')
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector(askBox)
  assert.equal(await page.locator(`${askBox} [data-more-toggle]:visible`).count(), 0)
  await page.close()
})

test('Show more expands the ask and keeps the button where it was on screen', async () => {
  const { page, toggle } = await openLongAsk()
  const before = (await toggle.boundingBox()).y
  await toggle.click()
  assert.equal(await toggle.textContent(), 'Show less')
  assert.ok(await page.locator(`${askBox} .c-more__body`).first().evaluate((body) => body.scrollHeight <= body.clientHeight + 1))
  await toggle.click()
  assert.ok(Math.abs((await toggle.boundingBox()).y - before) < 2)
  await page.close()
})

test('an expanded ask stays expanded when an agent reply re-renders the task', async () => {
  const { taskId, page, toggle } = await openLongAsk()
  await toggle.click()
  run('board-reply', [taskId, 'An agent reply.', '--as', 'test-agent'])
  await page.waitForSelector('text=An agent reply.')
  assert.equal(await page.locator(`${askBox} [data-more-toggle]`).first().textContent(), 'Show less')
  await page.close()
})

test('Copy on a multi-line copy block copies its newlines', async () => {
  const taskId = await newTask('Copy block test')
  run('board-reply', [taskId, 'Paste this:\n\n```copy\nfirst line\nsecond line\n```', '--as', 'test-agent'])
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.click('[data-copy]')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'first line\nsecond line')
  await context.close()
})

test('clicking the browser notification for an agent reply opens that task', async () => {
  const taskId = await newTask('Notification click test')
  const page = await browser.newPage()
  await page.addInitScript(() => {
    window.shown = []
    window.Notification = class {
      static permission = 'granted'
      constructor(title, options) { window.shown.push(this); Object.assign(this, { title, ...options }) }
    }
  })
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  run('board-reply', [taskId, 'Reply that notifies.', '--as', 'test-agent'])
  await page.waitForFunction((id) => window.shown.some((note) => note.tag === id), taskId)
  await page.evaluate((id) => window.shown.find((note) => note.tag === id).onclick(), taskId)
  assert.equal(await page.evaluate(() => location.hash), `#${taskId}`)
  await page.close()
})

test('approving a request updates the panel in place without rebuilding it', async () => {
  const taskId = await newTask('Approve in place test')
  run('board-reply', ['--approve', 'post_review', '--target', 'pg#1@abcdef1', taskId, 'Approve to post.', '--as', 'test-agent'])
  const page = await browser.newPage()
  await page.route('**/api/approvals/state', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isEnabled: true, isPaired: true }) }))
  await page.route(/\/api\/approvals\/\d+$/, async (route) => {
    await db.query("update board_items set state = 'work', action = 'Approved', updated = now() where id = $1", [taskId])
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isMovedToWork: true }) })
  })
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.evaluate(() => { document.querySelector('.c-thread').isOriginal = true })
  await page.click('[data-decide$=":approve"]')
  await page.waitForTimeout(1500)
  assert.equal(await page.evaluate(() => document.querySelector('.c-thread').isOriginal), true)
  assert.equal(await page.inputValue('[data-edit="state"]').catch(() => page.evaluate(() => document.querySelector('[data-edit="state"]').value)), 'work')
  await page.close()
})

const openLongThread = async () => {
  const taskId = await newTask('Long thread test')
  for (let index = 1; index <= 30; index += 1) await db.query("insert into board_comments (item_id, author, body) values ($1, 'test-agent', $2)", [taskId, `Message ${index}\nwith a second line`])
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } })
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('text=Message 30')
  await page.waitForTimeout(300)
  const distanceFromBottom = () => page.evaluate(() => { const body = document.querySelector('.c-panel__body'); return body.scrollHeight - body.scrollTop - body.clientHeight })
  const scrollTop = () => page.evaluate(() => document.querySelector('.c-panel__body').scrollTop)
  return { page, distanceFromBottom, scrollTop }
}

test('opening a task scrolls its conversation to the latest message', async () => {
  const { page, distanceFromBottom } = await openLongThread()
  assert.ok(await distanceFromBottom() < 2)
  await page.close()
})

test('Jump to top shows away from the top and scrolls there', async () => {
  const { page, scrollTop } = await openLongThread()
  assert.ok(await page.isVisible('[data-jump="top"]'))
  assert.ok(await page.isHidden('[data-jump="bottom"]'))
  await page.click('[data-jump="top"]')
  await page.waitForTimeout(1200)
  assert.equal(await scrollTop(), 0)
  assert.ok(await page.isHidden('[data-jump="top"]'))
  await page.close()
})

test('Jump to latest shows away from the bottom and scrolls there', async () => {
  const { page, distanceFromBottom } = await openLongThread()
  await page.evaluate(() => { document.querySelector('.c-panel__body').scrollTop = 0 })
  await page.waitForTimeout(200)
  assert.ok(await page.isVisible('[data-jump="bottom"]'))
  await page.click('[data-jump="bottom"]')
  await page.waitForTimeout(1200)
  assert.ok(await distanceFromBottom() < 2)
  assert.ok(await page.isHidden('[data-jump="bottom"]'))
  await page.close()
})

const missingThumbs = async () => {
  const taskId = await newTask('Thumbnail test')
  run('board-reply', [taskId, 'Missing `/var/shots/none-a.png` and `/var/shots/none-b.png`', '--as', 'test-agent'])
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.c-thumb')
  await page.waitForTimeout(300)
  const thumbs = await page.$$eval('.c-thumb', (links) => links.map((link) => {
    const box = link.getBoundingClientRect()
    return { width: box.width, height: box.height, isBroken: link.classList.contains('c-thumb--broken'), isImageShown: getComputedStyle(link.querySelector('img')).visibility !== 'hidden' }
  }))
  await page.close()
  return thumbs
}

test('message thumbnails keep a fixed 112 px square even when the image does not load', async () => {
  assert.deepEqual((await missingThumbs()).map(({ width, height }) => [width, height]), [[112, 112], [112, 112]])
})

test('a thumbnail whose image fails shows a placeholder instead of a broken icon', async () => {
  assert.deepEqual((await missingThumbs()).map(({ isBroken, isImageShown }) => [isBroken, isImageShown]), [[true, false], [true, false]])
})

test('Close task in the panel closes the task with the typed message', async () => {
  const taskId = await newTask('Close from the panel test')
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.click('[data-close-task]')
  await page.fill('[data-close-form] input[name="message"]', 'Cancelled, not needed')
  await page.click('[data-close-form] button[type="submit"]')
  await page.waitForSelector('text=Closed by owner: Cancelled, not needed')
  assert.equal((await db.query('select state from board_items where id = $1', [taskId])).rows[0].state, 'done')
  assert.equal(await page.locator('[data-close-task]').count(), 0)
  await page.close()
})

test('Cancel in the Close task field leaves the task open', async () => {
  const taskId = await newTask('Cancel close test')
  const page = await browser.newPage()
  await page.goto(`${BASE}/#${taskId}`, { waitUntil: 'networkidle' })
  await page.click('[data-close-task]')
  await page.click('[data-close-cancel]')
  assert.equal(await page.locator('[data-close-form]').count(), 0)
  assert.equal((await db.query('select state from board_items where id = $1', [taskId])).rows[0].state, 'work')
  await page.close()
})

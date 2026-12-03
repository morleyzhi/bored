import { chromium } from 'playwright'
import { join } from 'node:path'

const DOCS = join(import.meta.dirname, '..', 'docs')
const [detailId = 'M1', port = '4800'] = process.argv.slice(2)
const BASE = `http://127.0.0.1:${port}`
const browser = await chromium.launch()
const shoot = async ({ name, path, colorScheme = 'light', prepare, element }) => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, colorScheme })
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  if (prepare) await prepare(page)
  await page.waitForTimeout(500)
  const target = element ? page.locator(element).first() : page
  await target.screenshot({ path: join(DOCS, `${name}.png`), ...(element ? {} : { fullPage: !name.startsWith('detail') }) })
  console.log(join(DOCS, `${name}.png`))
  await page.close()
}
await shoot({ name: 'board', path: '/' })
await shoot({ name: 'board-dark', path: '/', colorScheme: 'dark' })
await shoot({ name: 'done-today', path: '/', prepare: async (page) => { await page.click('[data-toggle-done]'); await page.click('[data-range=today]') } })
await shoot({ name: 'detail', path: `/#${detailId}` })
await shoot({ name: 'detail-dark', path: `/#${detailId}`, colorScheme: 'dark' })
await shoot({ name: 'card', path: '/', element: '.c-card--attention' })
await shoot({ name: 'card-dark', path: '/', colorScheme: 'dark', element: '.c-card--attention' })
await shoot({ name: 'components', path: '/components' })
await shoot({ name: 'components-dark', path: '/components', colorScheme: 'dark' })
await browser.close()

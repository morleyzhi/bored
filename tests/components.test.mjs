import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const storage = new Map()
const context = vm.createContext({ URL, localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })
vm.runInContext(`${readFileSync(join(import.meta.dirname, '..', 'public', 'components.js'), 'utf8')}\nglobalThis.exported = { Avatar, Comment, Link, Markdown, TaskCard }`, context)
const { Link } = context.exported

test('Link renders a javascript: URL as plain text', () => {
  assert.equal(Link('javascript:alert(document.cookie)', 'Open'), 'Open')
})

test('Link renders a data: URL as plain text', () => {
  assert.equal(Link('data:text/html,<script>alert(1)</script>', 'Open'), 'Open')
})

test('Link keeps an https URL as a link', () => {
  assert.match(Link('https://example.com/a?b=1', 'Example'), /^<a href="https:\/\/example.com\/a\?b=1" target="_blank"/)
})

test('bold markers inside a URL leave the link intact', () => {
  assert.match(context.exported.Markdown('See https://example.com/a**b**c'), /href="https:\/\/example.com\/a\*\*b\*\*c"/)
})

test('Avatar renders an empty author without throwing', () => {
  assert.match(context.exported.Avatar(''), /c-avatar--agent/)
})

test('a copy block with several lines renders as a multi-line field that keeps its newlines', () => {
  const html = context.exported.Markdown('```copy\nfirst line\nsecond line\n```')
  assert.match(html, /<textarea[^>]*c-copy__input[^>]*rows="2"[^>]*>first line\nsecond line<\/textarea>/)
})

test('a one-line copy block stays a single-line field', () => {
  assert.match(context.exported.Markdown('```copy\nonly line\n```'), /<input class="c-input c-copy__input" readonly aria-label="Text to paste" value="only line">/)
})

const card = (fields) => context.exported.TaskCard({ id: 'T1', state: 'work', title: 'A task', priority: null, impact: null, holder: 'agent', updated: new Date().toISOString(), agent_reply_times: [], ...fields })
const cardTrail = (fields) => card(fields).match(/<div class="c-headrow__trail">([\s\S]*?)<\/div>/)?.[1] ?? ''

test('cards show priority as P0 to P3', () => {
  assert.deepEqual(['critical', 'high', 'medium', 'low'].map((priority) => cardTrail({ priority }).match(/P\d/)?.[0]), ['P0', 'P1', 'P2', 'P3'])
})

test('cards show impact as an icon with 1 to 3 filled bars, labeled with the level', () => {
  const icons = ['low', 'medium', 'high'].map((impact) => cardTrail({ impact }))
  assert.deepEqual(icons.map((html) => html.match(/aria-label="([^"]+)"/)?.[1]), ['Low impact', 'Medium impact', 'High impact'])
  assert.deepEqual(icons.map((html) => (html.match(/c-impact__bar--on/g) ?? []).length), [1, 2, 3])
})

test('a card with no priority or impact shows neither', () => {
  assert.equal(cardTrail({}), '')
  assert.doesNotMatch(card({}), /c-impact|>P\d/)
})

const LONG_BODY = Array.from({ length: 30 }, (_, index) => `Line ${index + 1}`).join('\n')

test('an agent reply renders in full, with no Show more', () => {
  assert.doesNotMatch(context.exported.Comment({ id: 1, author: 'test-agent', body: LONG_BODY, created: new Date().toISOString() }), /c-more/)
})

test('a long message from the owner keeps Show more', () => {
  assert.match(context.exported.Comment({ id: 2, author: 'owner', body: LONG_BODY, created: new Date().toISOString() }), /c-more/)
})

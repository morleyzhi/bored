import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const storage = new Map()
const context = vm.createContext({ URL, localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })
vm.runInContext(`${readFileSync(join(import.meta.dirname, '..', 'public', 'components.js'), 'utf8')}\nglobalThis.exported = { Avatar, Link, Markdown }`, context)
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

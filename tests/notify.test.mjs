import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { terminalNotifierArgs } = await import('../src/notify.mjs')
const argAfter = (args, flag) => args[args.indexOf(flag) + 1]

test('a reply that starts with a list dash is not passed to terminal-notifier as a flag', () => {
  const args = terminalNotifierArgs({ title: 'M1 Task', body: '- first item', itemId: 'M1' })
  assert.doesNotMatch(argAfter(args, '-message'), /^-/)
})

const { notificationCommand } = await import('../src/notify.mjs')

test('without terminal-notifier no banner is shown, since an osascript banner opens Script Editor when clicked', () => {
  assert.equal(notificationCommand({ title: 'M1 Task', body: 'Done', itemId: 'M1', path: '/nonexistent' }), null)
})

test('with terminal-notifier the banner opens the board item', () => {
  const dir = mkdtempSync(join(tmpdir(), 'board-notifier-'))
  writeFileSync(join(dir, 'terminal-notifier'), '')
  const [file, args] = notificationCommand({ title: 'M1 Task', body: 'Done', itemId: 'M1', path: dir })
  assert.equal(file, join(dir, 'terminal-notifier'))
  assert.match(argAfter(args, '-open'), /\/#M1$/)
})

const { plainText } = await import('../src/notify.mjs')

test('notification text drops markdown, keeps link text and drops URLs', () => {
  const reply = '**Done.** See [the PR](https://github.com/o/r/pull/1) and `mem board list`.\n\n- first\n- second\n\n```copy\nT-1 T-2\n```\nLog: https://example.com/log'
  assert.equal(plainText(reply), 'Done. See the PR and mem board list. • first • second T-1 T-2 Log:')
})

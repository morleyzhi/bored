import { test } from 'node:test'
import assert from 'node:assert/strict'

const { terminalNotifierArgs } = await import('../src/notify.mjs')
const argAfter = (args, flag) => args[args.indexOf(flag) + 1]

test('a reply that starts with a list dash is not passed to terminal-notifier as a flag', () => {
  const args = terminalNotifierArgs({ title: 'M1 Task', body: '- first item', itemId: 'M1' })
  assert.doesNotMatch(argAfter(args, '-message'), /^-/)
})

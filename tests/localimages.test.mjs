import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveLocalImage } from '../src/localImages.mjs'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'board-local-images-')))
const root = join(base, 'allowed')
const outside = join(base, 'outside')
mkdirSync(join(root, 'shots'), { recursive: true })
mkdirSync(outside)
writeFileSync(join(root, 'shots', 'x.png'), 'png')
writeFileSync(join(root, 'notes.txt'), 'text')
writeFileSync(join(outside, 'secret.png'), 'png')
symlinkSync(join(outside, 'secret.png'), join(root, 'link.png'))
symlinkSync(join(root, 'notes.txt'), join(root, 'notes.png'))
const resolve = (path) => resolveLocalImage(path, { roots: [root], home: base })

test('an image under an allowed folder resolves to its real path', async () => {
  assert.equal(await resolve(join(root, 'shots', 'x.png')), join(root, 'shots', 'x.png'))
})

test('a path that starts with ~ resolves under the home folder', async () => {
  assert.equal(await resolve('~/allowed/shots/x.png'), join(root, 'shots', 'x.png'))
})

test('a path with .. is refused even when it stays inside an allowed folder', async () => {
  await assert.rejects(resolve(`${root}/shots/../shots/x.png`), /not allowed/)
})

test('an image outside the allowed folders is refused', async () => {
  await assert.rejects(resolve(join(outside, 'secret.png')), /not allowed/)
})

test('a symlink inside an allowed folder that points outside it is refused', async () => {
  await assert.rejects(resolve(join(root, 'link.png')), /not allowed/)
})

test('a file without an image extension is refused', async () => {
  await assert.rejects(resolve(join(root, 'notes.txt')), /not allowed/)
})

test('an image-named symlink to a file that is not an image is refused', async () => {
  await assert.rejects(resolve(join(root, 'notes.png')), /not allowed/)
})

test('a relative path is refused', async () => {
  await assert.rejects(resolve('allowed/shots/x.png'), /not allowed/)
})

test('a missing image is reported as missing', async () => {
  await assert.rejects(resolve(join(root, 'shots', 'gone.png')), /No such image/)
})

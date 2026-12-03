import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

process.env.BORED_ALERTS = 'log'
const { listenForChanges } = await import('../src/events.mjs')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const fakeClients = ({ failFirstConnect = false } = {}) => {
  const clients = []
  const createClient = () => {
    const client = new EventEmitter()
    client.connect = async () => {
      if (!failFirstConnect || clients.length > 1) return
      client.emit('error', new Error('connection refused'))
      throw new Error('connection refused')
    }
    client.query = async () => {}
    client.end = async () => {}
    clients.push(client)
    return client
  }
  return { clients, createClient }
}

test('a connect that both errors and rejects reconnects once', async () => {
  const fake = fakeClients({ failFirstConnect: true })
  await listenForChanges({ createClient: fake.createClient, retryMs: 20 })
  await wait(200)
  assert.equal(fake.clients.length, 2)
})

test('a clean disconnect reconnects', async () => {
  const fake = fakeClients()
  await listenForChanges({ createClient: fake.createClient, retryMs: 20 })
  fake.clients[0].emit('end')
  await wait(200)
  assert.equal(fake.clients.length, 2)
})

import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildApp } from '../../../src/server/app.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { createTempGitRepo } from '../helpers/git-fixture.ts'
import type { ServerHello } from '../../../src/shared/events/types.ts'

test('GET /api/events sets the SSE content-type and delivers a published event', async t => {
  const eventBus = createEventBus()
  const app = buildApp({ eventBus })
  t.after(async () => {
    await app.close()
  })

  const address = await app.listen({ port: 0, host: '127.0.0.1' })
  const controller = new AbortController()
  t.after(() => controller.abort())

  const response = await fetch(new URL('/api/events', address), {
    signal: controller.signal,
    headers: { accept: 'text/event-stream' }
  })

  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/)

  const reader = response.body!.getReader()

  const preamble = await reader.read()
  assert.match(
    Buffer.from(preamble.value!).toString('utf-8'),
    /event: connected/
  )

  eventBus.publish({ type: 'review:created', reviewId: 'r1' })

  const { value } = await reader.read()
  const text = Buffer.from(value!).toString('utf-8')

  assert.match(text, /event: review:created/)
  assert.match(text, /"reviewId":"r1"/)
})

test('GET /api/events delivers the full body of a lifecycle event', async t => {
  const eventBus = createEventBus()
  const app = buildApp({ eventBus })
  t.after(async () => {
    await app.close()
  })

  const address = await app.listen({ port: 0, host: '127.0.0.1' })
  const controller = new AbortController()
  t.after(() => controller.abort())

  const response = await fetch(new URL('/api/events', address), {
    signal: controller.signal,
    headers: { accept: 'text/event-stream' }
  })
  const reader = response.body!.getReader()
  await reader.read()

  eventBus.publish({
    type: 'artifact-transition:applying',
    storeId: 'store-1',
    lifecycle: { id: 'operation-1', state: 'applying' }
  })

  const { value } = await reader.read()
  const text = Buffer.from(value!).toString('utf-8')
  assert.match(text, /event: artifact-transition:applying/)
  const data = JSON.parse(/data: (.*)/.exec(text)![1])
  assert.deepEqual(data, {
    storeId: 'store-1',
    id: 'operation-1',
    state: 'applying'
  })
})

test('GET /api/events delivers files:changed when watchFiles is enabled and a file changes', async t => {
  const fixture = await createTempGitRepo()
  t.after(fixture.cleanup)

  const app = buildApp({ repositoryPath: fixture.dir, watchFiles: true })
  t.after(async () => {
    await app.close()
  })

  const address = await app.listen({ port: 0, host: '127.0.0.1' })
  const controller = new AbortController()
  t.after(() => controller.abort())

  const response = await fetch(new URL('/api/events', address), {
    signal: controller.signal,
    headers: { accept: 'text/event-stream' }
  })

  const reader = response.body!.getReader()
  await reader.read() // 'connected' preamble

  writeFileSync(join(fixture.dir, 'edited.txt'), 'hello')

  const { value } = await reader.read()
  const text = Buffer.from(value!).toString('utf-8')

  assert.match(text, /event: files:changed/)
})

async function readHello(
  app: ReturnType<typeof buildApp>,
  t: TestContext
): Promise<ServerHello> {
  const address = await app.listen({ port: 0, host: '127.0.0.1' })
  const controller = new AbortController()
  t.after(() => controller.abort())

  const response = await fetch(new URL('/api/events', address), {
    signal: controller.signal,
    headers: { accept: 'text/event-stream' }
  })
  const { value } = await response.body!.getReader().read()
  const text = Buffer.from(value!).toString('utf-8')
  const dataLine = text.split('\n').find(line => line.startsWith('data:'))
  assert.ok(dataLine, `no data line in: ${text}`)
  return JSON.parse(dataLine.slice('data:'.length)) as ServerHello
}

test('the connected greeting carries the instanceId passed to buildApp', async t => {
  const app = buildApp({ instanceId: 'instance-a' })
  t.after(async () => {
    await app.close()
  })

  assert.deepEqual(await readHello(app, t), { instanceId: 'instance-a' })
})

test('each app instance gets its own random instanceId by default', async t => {
  const first = buildApp()
  const second = buildApp()
  t.after(async () => {
    await first.close()
    await second.close()
  })

  const a = await readHello(first, t)
  const b = await readHello(second, t)

  assert.equal(typeof a.instanceId, 'string')
  assert.ok(a.instanceId.length > 0)
  assert.notEqual(a.instanceId, b.instanceId)
})

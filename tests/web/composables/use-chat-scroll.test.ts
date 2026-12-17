import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { effectScope, nextTick, reactive, shallowRef } from 'vue'
import { useChatScroll } from '@/composables/use-chat-scroll'
import type { ChatItem } from '@/utils/agent-chat'

function setup(t: TestContext) {
  const active = shallowRef(true)
  const items = reactive<ChatItem[]>([])
  const requestCount = shallowRef(0)
  const positions: number[] = []
  const scope = effectScope()
  t.after(() => scope.stop())
  const { onScroll, followOutput } = scope.run(() =>
    useChatScroll({
      active: () => active.value,
      items: () => items,
      requestCount,
      scrollTo: top => positions.push(top)
    })
  )!
  function scroll(verticalPosition: number, verticalSize = 1000) {
    onScroll({ verticalPosition, verticalSize, verticalContainerSize: 400 })
  }
  return { active, items, requestCount, positions, scroll, followOutput }
}

// The watcher waits for Vue to render the new content before it scrolls.
async function flushOutput() {
  await nextTick()
  await nextTick()
}

test('follows streamed text, requests and resizes near the bottom', async t => {
  const { items, requestCount, positions, scroll } = setup(t)
  scroll(576)
  const message = reactive({
    kind: 'agent' as const,
    id: 'a',
    at: 0,
    text: 'Hi'
  })
  items.push(message)
  await flushOutput()
  assert.equal(positions.pop(), Number.MAX_SAFE_INTEGER)
  message.text += '!'
  await flushOutput()
  assert.equal(positions.pop(), Number.MAX_SAFE_INTEGER)
  requestCount.value++
  await flushOutput()
  assert.equal(positions.pop(), Number.MAX_SAFE_INTEGER)
  scroll(576, 1400)
  await flushOutput()
  assert.equal(positions.pop(), Number.MAX_SAFE_INTEGER)
})

test('keeps the reading position until the user starts a new turn', async t => {
  const { items, requestCount, positions, scroll } = setup(t)
  scroll(575)
  items.push({ kind: 'agent', id: 'a', at: 0, text: 'Hello' })
  requestCount.value++
  await flushOutput()
  assert.equal(positions.length, 0)
  items.push({ kind: 'user', id: 'u', at: 0, text: 'More', context: [] })
  await flushOutput()
  assert.equal(positions.at(-1), Number.MAX_SAFE_INTEGER)
})

test('ignores hidden scroll events and restores the position on return', async t => {
  const { active, items, positions, scroll } = setup(t)
  scroll(120)
  active.value = false
  await nextTick()
  scroll(0, 0)
  items.push({ kind: 'user', id: 'u', at: 0, text: 'More', context: [] })
  await flushOutput()
  assert.deepEqual(positions, [])
  active.value = true
  await flushOutput()
  assert.deepEqual(positions, [120])
})

test('cancels a pending scroll when hidden and follows on return', async t => {
  const { active, positions, followOutput } = setup(t)
  const pending = followOutput()
  active.value = false
  await pending
  assert.deepEqual(positions, [])
  active.value = true
  await flushOutput()
  assert.deepEqual(positions, [Number.MAX_SAFE_INTEGER])
})

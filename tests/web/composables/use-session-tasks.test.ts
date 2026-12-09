import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useAgentStore } from '@/stores/agent-store'
import { useSessionTasks } from '@/composables/use-session-tasks'
import { setStorageBackend } from '@/utils/safe-storage'
import type { AgentSessionInfo } from '@/api/types'

class FakeEventSource {
  static readonly CLOSED = 2
  readyState = 1
  addEventListener() {}
  close() {
    this.readyState = FakeEventSource.CLOSED
  }
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json' }
  })

let originalFetch: typeof fetch
let pinia: ReturnType<typeof createPinia>
let list: AgentSessionInfo[]
let assignmentReads: number

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  originalFetch = globalThis.fetch
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- test double
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
  const storage = new Map<string, string>()
  setStorageBackend({
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k)
  })
  assignmentReads = 0
  globalThis.fetch = async input => {
    const url = typeof input === 'string' ? input : (input as URL).toString()
    if (url === '/api/agent/presets') return json([])
    if (url === '/api/agent/sessions') return json(list)
    if (url.startsWith('/api/tasks/sessions/')) {
      assignmentReads++
      return json({ sessionId: 's1', version: 0, taskIds: [] })
    }
    // Task and type catalogs: empty pages.
    return json({ storeId: 'st', storeEpoch: 1, items: [], nextCursor: null })
  }
})

afterEach(() => {
  // eslint-disable-next-line no-underscore-dangle -- Pinia keeps no public list of its stores
  pinia._s.forEach(store => store.$dispose())
  globalThis.fetch = originalFetch
  setStorageBackend(null)
  mock.timers.reset()
})

const info = (taskIds: string[]): AgentSessionInfo => ({
  id: 's1',
  presetId: 'pi',
  name: 'Chat',
  status: 'ready',
  reviewId: null,
  autoApprove: false,
  error: null,
  taskIds
})

const settle = () => new Promise(resolve => setTimeout(resolve, 30))

test('the assignment is read again only when the task ids change, not when the list repeats them', async () => {
  list = [info(['t1'])]
  const store = useAgentStore()
  await store.init()
  const scope = effectScope()
  try {
    scope.run(() => useSessionTasks({ chatId: 's1', active: true }))
    await settle()
    const first = assignmentReads
    assert.ok(first >= 1, 'the widget reads the assignment when it opens')

    // A new list with equal data: new objects and a new taskIds array.
    list = [info(['t1'])]
    await store.refreshSessions()
    await settle()
    assert.equal(assignmentReads, first, 'equal data does not read again')

    list = [info(['t1', 't2'])]
    await store.refreshSessions()
    await settle()
    assert.equal(assignmentReads, first + 1, 'changed ids read once')
  } finally {
    scope.stop()
  }
})

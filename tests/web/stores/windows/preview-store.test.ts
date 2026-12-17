import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { watch } from 'vue'
import { trackWindowTransition } from '@/utils/windows/window-elements'
import { createPinia, setActivePinia } from 'pinia'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useWindowStore } from '@/stores/windows/window-store'
import { useAgentStore } from '@/stores/agent-store'
import { createChatState } from '@/utils/agent-chat'
import { setStorageBackend } from '@/utils/safe-storage'
import { previewFingerprint, findDiagram } from '@/utils/windows/preview-source'

const originalFetch = globalThis.fetch
beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  globalThis.fetch = originalFetch
  setStorageBackend(null)
})
test('heading navigation reuses a file tab and does not persist navigation requests', () => {
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  const store = usePreviewStore()
  const source = {
    type: 'file',
    path: '.claude/report.md',
    ref: 'WORKTREE'
  } as const
  const id = store.open('markdown', source, {
    title: 'Report',
    anchor: 'results'
  })
  assert.equal(store.anchorRequests[id], 'results')
  assert.ok(!saved.get('githuman:preview:v1')?.includes('results'))
  assert.equal(
    store.open('markdown', source, { title: 'Report', anchor: 'details' }),
    id
  )
  assert.equal(store.anchorRequests[id], 'details')
  assert.equal(store.tabs.length, 1)
  store.close(id)
  assert.equal(store.anchorRequests[id], undefined)
})
test('file previews deduplicate by source, retain state and close only their own window', () => {
  const store = usePreviewStore()
  const source = { type: 'file', path: 'a.md', ref: 'WORKTREE' } as const
  const id = store.open('markdown', source, { title: 'a' })
  store.tabs[0]!.scroll.y = 300
  useWindowStore().ensure('preview').minimized = true
  assert.equal(store.open('markdown', source, { title: 'a' }), id)
  assert.equal(store.tabs[0]?.scroll.y, 300)
  assert.equal(useWindowStore().ensure('preview').minimized, false)
  store.open('markdown', { ...source, ref: 'INDEX' }, { title: 'staged a' })
  assert.equal(store.tabs.length, 2)
  useWindowStore().focus('terminal')
  store.closeAll()
  assert.equal(useWindowStore().ensure('preview').open, false)
  assert.equal(useWindowStore().ensure('terminal').open, true)
})
test('reload restores locators and view state without persisting document data', () => {
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  const store = usePreviewStore()
  store.open(
    'diagram',
    { type: 'file', path: 'a.md', ref: 'WORKTREE' },
    { title: 'a · 1', content: 'private diagram text' }
  )
  store.tabs[0]!.scale = 2
  store.remember()
  assert.ok(!saved.get('githuman:preview:v1')?.includes('private diagram text'))
  setActivePinia(createPinia())
  const restored = usePreviewStore()
  assert.equal(restored.tabs[0]?.scale, 2)
  assert.equal(restored.activeId, restored.tabs[0]?.id)
  assert.equal(restored.data[restored.tabs[0].id]?.loaded, false)
  assert.equal(restored.data[restored.tabs[0].id]?.text, '')
})
test('missing files retain a tab and can recover; inactive tabs do not load', async () => {
  let missing = true
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return missing
      ? new Response('{}', { status: 404 })
      : new Response('# Returned', {
          headers: { 'Content-Type': 'text/plain' }
        })
  }
  const store = usePreviewStore()
  const id = store.open(
    'markdown',
    { type: 'file', path: 'a.md', ref: 'WORKTREE' },
    { title: 'a' }
  )
  assert.equal(calls, 0)
  await store.load(id)
  assert.equal(store.runtime(id).missing, 'file')
  assert.equal(store.tabs.length, 1)
  missing = false
  await store.load(id)
  assert.equal(store.runtime(id).missing, null)
  assert.equal(store.runtime(id).text, '# Returned')
})
test('closing a tab during a request cannot bring back its runtime data', async () => {
  let answer: ((response: Response) => void) | undefined
  globalThis.fetch = () =>
    new Promise(resolve => {
      answer = resolve
    })
  const store = usePreviewStore()
  const id = store.open(
    'markdown',
    { type: 'file', path: 'a.md', ref: 'WORKTREE' },
    { title: 'a' }
  )
  const request = store.load(id)
  store.close(id)
  assert.ok(answer)
  answer(new Response('late'))
  await request
  assert.equal(store.data[id], undefined)
})
test('diagram locators prefer unchanged content then fall back to the previous position', () => {
  const fingerprint = previewFingerprint('old')
  assert.equal(findDiagram(['new', 'old'], 0, fingerprint), 1)
  assert.equal(findDiagram(['edited'], 0, fingerprint), 0)
  assert.equal(findDiagram([], 0, fingerprint), -1)
})
test('message diagrams resolve without a mounted chat and keep missing sources', async () => {
  const agent = useAgentStore()
  const chat = createChatState()
  chat.items.push({
    kind: 'agent',
    id: 'ev:12',
    at: 0,
    text: '```mermaid\ngraph TD; A-->B\n```'
  })
  agent.chats.session = {
    info: {
      id: 'session',
      presetId: 'test',
      name: 'Test',
      status: 'ready',
      reviewId: null,
      autoApprove: false,
      error: null
    },
    chat,
    pendingContext: [],
    error: null,
    reviewStale: false,
    closing: false,
    seq: 1
  }
  const store = usePreviewStore()
  const id = store.open(
    'diagram',
    { type: 'message', sessionId: 'session', messageId: 'ev:12' },
    { title: 'chat · 1', content: 'graph TD; A-->B\n' }
  )
  await store.load(id)
  assert.equal(store.runtime(id).text.trim(), 'graph TD; A-->B')
  delete agent.chats.session
  await store.load(id)
  assert.equal(store.runtime(id).missing, 'message')
  assert.equal(store.tabs.length, 1)
})

test('opening an edited or moved diagram reuses its original tab', () => {
  const store = usePreviewStore()
  const source = { type: 'file', path: 'a.md', ref: 'WORKTREE' } as const
  const old = 'graph TD; A-->B\n'
  const fresh = 'graph TD; A-->C\n'
  const id = store.open('diagram', source, { title: 'a · 1', content: old })
  const text = `\`\`\`mermaid\ngraph TD; X-->Y\n\`\`\`\n\`\`\`mermaid\n${old}\`\`\``
  assert.equal(
    store.open('diagram', source, {
      title: 'a · 2',
      index: 1,
      content: old,
      sourceText: text
    }),
    id
  )
  assert.equal(store.tabs[0]?.index, 1)
  assert.equal(
    store.open('diagram', source, {
      title: 'a · 2',
      index: 1,
      content: fresh
    }),
    id
  )
  assert.equal(store.tabs.length, 1)
})

test('local files open active tabs without uploading or persisting their contents', async () => {
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  globalThis.fetch = () => {
    throw new Error('Local previews must not fetch from the server')
  }
  const store = usePreviewStore()
  const id = store.openLocal(new File(['# Local document'], 'local.md'))!
  assert.equal(store.activeId, id)
  await store.load(id)
  assert.equal(store.runtime(id).text, '# Local document')
  const imageId = store.openLocal(
    new File(['image'], 'image.png', { type: 'image/png' })
  )!
  assert.equal(store.activeId, imageId)
  assert.equal(store.tabs.length, 2)
  await store.load(imageId)
  const url = store.runtime(imageId).image
  assert.match(url, /^blob:/)
  assert.equal((await fetchOriginalBlob(url)).size, 5)
  store.close(imageId)
  await assert.rejects(fetchOriginalBlob(url))
  const preferences = saved.get('githuman:preview:v1')!
  assert.deepEqual(JSON.parse(preferences).tabs, [])
  assert.ok(!preferences.includes('Local document'))
  setActivePinia(createPinia())
  assert.equal(usePreviewStore().tabs.length, 0)
})
async function fetchOriginalBlob(url: string) {
  return (await originalFetch(url)).blob()
}
test('local PDF retains its File without a URL and unsupported files do not create tabs', async () => {
  const store = usePreviewStore()
  assert.equal(store.openLocal(new File(['binary'], 'program.exe')), null)
  assert.equal(store.tabs.length, 0)
  const id = store.openLocal(
    new File(['%PDF-1.7'], 'document.pdf', { type: 'application/pdf' })
  )!
  await store.load(id)
  assert.equal(store.activeTab?.kind, 'pdf')
  assert.equal(store.runtime(id).pdf?.name, 'document.pdf')
  store.closeAll()
  assert.equal(store.data[id], undefined)
})

test('local diagrams retain their file after the Markdown tab closes', async () => {
  const store = usePreviewStore()
  const id = store.openLocal(
    new File(['```mermaid\ngraph TD\nA-->B\n```'], 'diagram.md')
  )!
  await store.load(id)
  const source = store.activeTab!.source
  const diagramId = store.open('diagram', source, {
    title: 'diagram.md · diagram · 1',
    content: 'graph TD\nA-->B\n'
  })
  store.close(id)
  await store.load(diagramId)
  assert.equal(store.runtime(diagramId).missing, null)
  assert.equal(store.runtime(diagramId).text, 'graph TD\nA-->B\n')
  store.close(diagramId)
  assert.equal(store.tabs.length, 0)
})

test('closing all previews captures the intact window and retains image URLs until motion ends', async () => {
  const store = usePreviewStore()
  const first = store.openLocal(new File(['one'], 'one.png'))!
  const second = store.openLocal(new File(['two'], 'two.png'))!
  await store.load(first)
  await store.load(second)
  let finish!: () => void
  const transition = new Promise<void>(resolve => {
    finish = resolve
  })
  let capturedTabs = 0
  const stop = watch(
    () => useWindowStore().ensure('preview').open,
    open => {
      if (open) return
      capturedTabs = store.tabs.length
      trackWindowTransition('preview', transition)
    },
    { flush: 'sync' }
  )
  const original = URL.revokeObjectURL
  const released: string[] = []
  URL.revokeObjectURL = url => {
    released.push(url)
    original(url)
  }
  try {
    store.closeAll()
    assert.equal(capturedTabs, 2)
    assert.equal(store.tabs.length, 0)
    assert.deepEqual(released, [])
    finish()
    await transition
    assert.equal(released.length, 2)
  } finally {
    finish()
    stop()
    URL.revokeObjectURL = original
  }
})

test('project PDFs restore by locator and load bytes without changing message image identity', async () => {
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  const calls: string[] = []
  globalThis.fetch = async input => {
    calls.push(input instanceof Request ? input.url : input.toString())
    return new Response('%PDF-1.7\n', {
      headers: { 'Content-Type': 'application/pdf' }
    })
  }
  const store = usePreviewStore()
  const source = { type: 'file', path: 'chapter.pdf', ref: 'WORKTREE' } as const
  const id = store.open('pdf', source, { title: 'Chapter' })
  store.tabs[0]!.index = 3
  assert.equal(store.open('pdf', source, { title: 'Chapter' }), id)
  await store.load(id)
  assert.equal(await store.data[id]?.pdf?.text(), '%PDF-1.7\n')
  assert.match(calls[0]!, /\/api\/project-files\/content\?path=chapter.pdf/)
  store.remember()
  setActivePinia(createPinia())
  const restored = usePreviewStore()
  assert.equal(restored.tabs[0]?.kind, 'pdf')
  assert.equal(restored.tabs[0]?.index, 3)
  assert.equal(restored.data[id]?.pdf, null)
  const message = {
    type: 'message',
    sessionId: 'chat',
    messageId: 'msg'
  } as const
  assert.notEqual(
    restored.open('image', message, { title: 'First', index: 0, content: 'a' }),
    restored.open('image', message, { title: 'Second', index: 1, content: 'b' })
  )
})

test('closing a project PDF cancels its in-flight request', async () => {
  let aborted = false
  globalThis.fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => {
          aborted = true
          reject(new DOMException('Cancelled', 'AbortError'))
        },
        { once: true }
      )
    })
  const store = usePreviewStore()
  const id = store.open(
    'pdf',
    { type: 'file', path: 'chapter.pdf', ref: 'WORKTREE' },
    { title: 'Chapter' }
  )
  const pending = store.load(id)
  store.close(id)
  await pending
  assert.equal(aborted, true)
  assert.equal(store.data[id], undefined)
})

test('a line request is one-shot, repeats on reopen and is never persisted', () => {
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  const store = usePreviewStore()
  const source = { type: 'file', path: 'a.ts', ref: 'WORKTREE' } as const
  const id = store.open('text', source, { title: 'a.ts', line: 12 })
  assert.equal(store.lineRequests[id], true)
  delete store.lineRequests[id]
  assert.equal(store.open('text', source, { title: 'a.ts', line: 12 }), id)
  assert.equal(store.lineRequests[id], true)
  delete store.lineRequests[id]
  store.open('text', source, { title: 'a.ts' })
  assert.equal(store.lineRequests[id], undefined)
  assert.ok(!saved.get('githuman:preview:v1')?.includes('lineRequests'))
  store.open('text', source, { title: 'a.ts', line: 3 })
  store.close(id)
  assert.equal(store.lineRequests[id], undefined)
})

test('artifact previews read all verified chunks, strip frontmatter and reuse persisted locators', async () => {
  const storeId = '11111111-1111-4111-8111-111111111111'
  const artifactId = '22222222-2222-4222-8222-222222222222'
  const header = '---\ntitle: Historical\n---\n'
  const body = '# Artifact body\nПривет\n'
  const bytes = new TextEncoder().encode(header + body).length
  const headerBytes = new TextEncoder().encode(header).length
  const saved = new Map<string, string>()
  setStorageBackend({
    getItem: key => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  })
  const offsets: number[] = []
  globalThis.fetch = async input => {
    const url = input instanceof Request ? input.url : input.toString()
    const metadata = {
      storeId,
      id: artifactId,
      sha256: 'hash',
      bytes,
      bodyStartLine: 4,
      title: 'Current title'
    }
    if (!url.includes('/content?')) return Response.json(metadata)
    const offset = Number(
      new URL(url, 'http://localhost').searchParams.get('offset')
    )
    offsets.push(offset)
    return Response.json({
      ...metadata,
      totalBytes: bytes,
      offset,
      nextOffset: offset === 0 ? headerBytes : null,
      text: offset === 0 ? header : body
    })
  }
  const store = usePreviewStore()
  const source = { type: 'artifact', storeId, artifactId } as const
  const id = store.open('markdown', source, { title: 'Link label' })
  await store.load(id)
  assert.equal(store.data[id]?.text, body)
  assert.equal(store.tabs[0]?.title, 'Current title')
  assert.deepEqual(offsets, [0, headerBytes])
  assert.equal(store.open('markdown', source, { title: 'Another link' }), id)
  assert.equal(store.tabs.length, 1)
  assert.ok(!saved.get('githuman:preview:v1')?.includes('Artifact body'))
  setActivePinia(createPinia())
  const restored = usePreviewStore()
  assert.deepEqual(restored.tabs[0]?.source, source)
  assert.equal(restored.data[id]?.text, '')
  globalThis.fetch = async () =>
    Response.json({
      storeId: '33333333-3333-4333-8333-333333333333',
      id: artifactId
    })
  await restored.load(id)
  assert.match(restored.data[id]?.error ?? '', /another artifact store/)
  assert.equal(restored.data[id]?.text, '')
})

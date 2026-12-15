import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useNotesStore } from '@/stores/notes-store'
import { useAgentStore } from '@/stores/agent-store'
import { notesApi } from '@/api/notes'
import { useNoteChatDrop } from '@/composables/notes/use-note-chat-drop'
import { useNoteDragDrop } from '@/composables/notes/use-note-drag-drop'
import en from '@/i18n/en-US/index'
import { NOTE_DRAG_TYPE } from '@/utils/notes/drag-drop'

const renderer = createRenderer<object, object>({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null
})

const event = (payload: unknown, type = NOTE_DRAG_TYPE) =>
  ({
    dataTransfer: { types: [type], getData: () => JSON.stringify(payload) },
    preventDefault() {},
    stopPropagation() {}
  }) as unknown as DragEvent

test('note drops preserve the target chat and reject folders and foreign notes', async t => {
  const pinia = createPinia()
  const notes = useNotesStore(pinia)
  const agent = useAgentStore(pinia)
  notes.index = {
    ...notes.index,
    storageId: 's',
    entries: [{ path: 'a/n.md', id: 'n', folder: false, tags: [], error: null }]
  }
  let target: string | null = 'first'
  let drag!: ReturnType<typeof useNoteChatDrop>
  const notices: unknown[] = []
  const app = renderer.createApp(
    defineComponent({
      setup() {
        drag = useNoteChatDrop(() => target)
        return () => null
      }
    })
  )
  app.config.globalProperties.$q = {
    notify: (value: unknown) => notices.push(value)
  } as never
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  t.after(() => app.unmount())
  const add = t.mock.method(agent, 'addContext', () => 'added' as const)
  const save = t.mock.method(notes, 'save', async () => {
    target = 'second'
    return true
  })
  t.mock.method(
    notesApi,
    'read',
    async () =>
      ({ id: 'n', storageId: 's', path: 'a/n.md' }) as Awaited<
        ReturnType<typeof notesApi.read>
      >
  )
  const payload = { kind: 'note', id: 'n', storageId: 's' }
  const over = event(payload)
  drag.over(over)
  assert.equal(over.dataTransfer!.dropEffect, 'copy')
  await drag.drop(event(payload))
  assert.deepEqual(save.mock.calls[0]!.arguments, ['a/n.md'])
  assert.deepEqual(add.mock.calls[0]!.arguments, [
    { kind: 'note', noteId: 'n', storageId: 's', name: 'n.md' },
    'first'
  ])
  for (const invalid of [
    { kind: 'folder', path: 'a', storageId: 's' },
    { ...payload, storageId: 'other' },
    { ...payload, id: 'missing' }
  ]) {
    await drag.drop(event(invalid))
  }
  await drag.drop(event(payload, 'text/plain'))
  target = null
  await drag.drop(event(payload))
  assert.equal(add.mock.callCount(), 1)
  target = 'first'
  t.mock.method(notes, 'save', async () => false)
  await drag.drop(event(payload))
  assert.equal(add.mock.callCount(), 1)
  assert.equal(notices.length, 1)
})

test('chat dragover refuses local folders and foreign notes', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {}
  })
  t.after(() => {
    if (previous) {
      Object.defineProperty(globalThis, 'document', previous)
    } else {
      Reflect.deleteProperty(globalThis, 'document')
    }
  })
  const pinia = createPinia()
  const notes = useNotesStore(pinia)
  useAgentStore(pinia)
  notes.index = {
    ...notes.index,
    storageId: 's',
    entries: [
      { path: 'a', folder: true, tags: [], error: null },
      { path: 'a/n.md', id: 'n', folder: false, tags: [], error: null }
    ]
  }
  let drag!: ReturnType<typeof useNoteChatDrop>
  let tree!: ReturnType<typeof useNoteDragDrop>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        tree = useNoteDragDrop(() => {})
        drag = useNoteChatDrop(() => 'chat')
        return () => null
      }
    })
  )
  app.config.globalProperties.$q = {
    notify: () => {},
    dialog: () => ({ onOk: () => {}, onDismiss: () => {} })
  } as never
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  t.after(() => app.unmount())
  const start = (path: string) =>
    tree.start(
      {
        dataTransfer: {
          types: [NOTE_DRAG_TYPE],
          setData() {},
          getData: () => ''
        },
        preventDefault: t.mock.fn(),
        stopPropagation: t.mock.fn()
      } as unknown as DragEvent,
      path
    )
  const over = () => {
    const preventDefault = t.mock.fn()
    const e = {
      dataTransfer: { types: [NOTE_DRAG_TYPE], getData: () => '' },
      preventDefault,
      stopPropagation: t.mock.fn()
    } as unknown as DragEvent
    return { e, preventDefault }
  }

  start('a')
  let current = over()
  drag.over(current.e)
  assert.equal(current.preventDefault.mock.callCount(), 0)
  assert.equal(drag.hovered.value, false)

  start('a/n.md')
  notes.index = { ...notes.index, storageId: 'other' }
  current = over()
  drag.over(current.e)
  assert.equal(current.preventDefault.mock.callCount(), 0)
  assert.equal(drag.hovered.value, false)

  notes.index = { ...notes.index, storageId: 's' }
  current = over()
  drag.over(current.e)
  assert.equal(current.preventDefault.mock.callCount(), 1)
  assert.equal(current.e.dataTransfer!.dropEffect, 'copy')
  assert.equal(drag.hovered.value, true)

  tree.end()
  current = over()
  drag.over(current.e)
  assert.equal(current.preventDefault.mock.callCount(), 1)
  assert.equal(drag.hovered.value, true)
})

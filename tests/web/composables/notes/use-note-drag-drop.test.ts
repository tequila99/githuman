import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import en from '@/i18n/en-US/index'
import { useNotesStore } from '@/stores/notes-store'
import { useNoteDragDrop } from '@/composables/notes/use-note-drag-drop'
import { NOTE_DRAG_TYPE } from '@/utils/notes/drag-drop'

// A renderer supplies setup and lifecycle for composable tests.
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

function mount(t: TestContext, confirm = true) {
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
  const store = useNotesStore(pinia)
  store.index = {
    ...store.index,
    storageId: 's',
    entries: [
      { path: 'a', folder: true, tags: [], error: null },
      { path: 'b', folder: true, tags: [], error: null },
      { path: 'a/n.md', id: 'n', folder: false, tags: [], error: null }
    ]
  }
  const moved: string[][] = []
  const notices: unknown[] = []
  const dialogs: { message: string }[] = []
  let drag!: ReturnType<typeof useNoteDragDrop>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        drag = useNoteDragDrop((path, target) => moved.push([path, target]))
        return () => null
      }
    })
  )
  app.config.globalProperties.$q = {
    notify: (notice: unknown) => notices.push(notice),
    dialog: (options: { message: string }) => {
      dialogs.push(options)
      return {
        onOk(callback: () => void) {
          if (confirm) callback()
          return this
        },
        onDismiss(callback: () => void) {
          callback()
          return this
        }
      }
    }
  } as never
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  t.after(() => app.unmount())
  return { store, drag, moved, notices, dialogs }
}

function event(t: TestContext, type = NOTE_DRAG_TYPE, value = '') {
  const values = new Map([[type, value]])
  return {
    dataTransfer: {
      types: [type],
      setData: (key: string, data: string) => values.set(key, data),
      getData: (key: string) => values.get(key) ?? ''
    },
    preventDefault: t.mock.fn(),
    stopPropagation: t.mock.fn()
  } as unknown as DragEvent
}

test('drag starts with the entry kind and preserves note identity', t => {
  const { drag } = mount(t)
  for (const [path, payload] of [
    ['a', { kind: 'folder', path: 'a', storageId: 's' }],
    ['a/n.md', { kind: 'note', id: 'n', storageId: 's' }]
  ] as const) {
    const e = event(t)
    drag.start(e, path)
    assert.deepEqual(
      JSON.parse(e.dataTransfer!.getData(NOTE_DRAG_TYPE)),
      payload
    )
    assert.equal(e.dataTransfer!.effectAllowed, 'copyMove')
  }
})

test('dragover refuses forbidden targets of a local drag without bubbling', t => {
  const { drag } = mount(t)
  drag.start(event(t), 'a')
  for (const [folder, accepted] of [
    ['a', false],
    ['', false],
    ['b', true]
  ] as const) {
    const e = event(t)
    drag.over(e, folder)
    const calls = (fn: unknown) =>
      (fn as ReturnType<typeof t.mock.fn>).mock.callCount()
    assert.equal(calls(e.preventDefault), accepted ? 1 : 0, folder)
    assert.equal(calls(e.stopPropagation), 1, folder)
    assert.equal(drag.hovered.value, accepted ? folder : null)
  }
  drag.end()
  const external = event(t)
  drag.over(external, 'a')
  assert.equal(drag.hovered.value, 'a')
})

test('drops require an existing destination and notify the page only after success', async t => {
  const { store, drag, moved } = mount(t)
  const rename = t.mock.method(store, 'rename', async () => true)
  await drag.drop(
    event(
      t,
      NOTE_DRAG_TYPE,
      JSON.stringify({ kind: 'folder', path: 'a', storageId: 's' })
    ),
    'b'
  )
  await drag.drop(
    event(
      t,
      NOTE_DRAG_TYPE,
      JSON.stringify({ kind: 'note', id: 'n', storageId: 's' })
    ),
    ''
  )
  assert.deepEqual(
    rename.mock.calls.map(call => call.arguments),
    [
      ['a', 'a', true, 'b/a', undefined, true],
      ['a/n.md', 'n.md', false, 'n.md', 'n', true]
    ]
  )
  assert.deepEqual(moved, [
    ['a', 'b/a'],
    ['a/n.md', 'n.md']
  ])
})

test('invalid child drops stop propagation and external drags never rename', async t => {
  const { store, drag, moved, notices } = mount(t)
  const rename = t.mock.method(store, 'rename', async () => true)
  const invalid = event(
    t,
    NOTE_DRAG_TYPE,
    JSON.stringify({ kind: 'folder', path: 'a', storageId: 's' })
  )
  await drag.drop(invalid, 'a')
  assert.equal(
    (
      invalid.stopPropagation as unknown as ReturnType<typeof t.mock.fn>
    ).mock.callCount(),
    1
  )
  await drag.drop(event(t, 'text/plain', 'a'), 'b')
  await drag.drop(event(t, 'Files'), 'b')
  assert.equal(rename.mock.callCount(), 0)
  assert.deepEqual(moved, [])
  assert.deepEqual(notices, [])
})

test('a rejected move shows the error and keeps the current navigation', async t => {
  const { store, drag, moved, notices } = mount(t)
  t.mock.method(store, 'rename', async () => {
    store.error = 'Folder no longer exists.'
    return false
  })
  await drag.drop(
    event(
      t,
      NOTE_DRAG_TYPE,
      JSON.stringify({ kind: 'folder', path: 'a', storageId: 's' })
    ),
    'b'
  )
  assert.deepEqual(moved, [])
  assert.equal(notices.length, 1)
  assert.equal((notices[0] as { caption: string }).caption, store.error)
})

for (const kind of ['note', 'folder'] as const) {
  test(`root move confirmation can cancel a ${kind} move`, async t => {
    const { store, drag, moved, dialogs } = mount(t, false)
    store.index.entries.push({
      path: 'a/sub',
      folder: true,
      tags: [],
      error: null
    })
    const rename = t.mock.method(store, 'rename', async () => true)
    const payload =
      kind === 'note'
        ? { kind, id: 'n', storageId: 's' }
        : { kind, path: 'a/sub', storageId: 's' }
    await drag.drop(event(t, NOTE_DRAG_TYPE, JSON.stringify(payload)), '')
    assert.equal(rename.mock.callCount(), 0)
    assert.deepEqual(moved, [])
    assert.equal(dialogs.length, 1)
    assert.match(dialogs[0]!.message, /notes root folder/)
    assert.ok(
      dialogs[0]!.message.includes(kind === 'note' ? 'a/n.md' : 'a/sub')
    )
    await drag.drop(event(t, NOTE_DRAG_TYPE, JSON.stringify(payload)), 'b')
    assert.equal(rename.mock.callCount(), 1)
  })
}

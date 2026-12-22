import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent, shallowRef } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import { routeLocationKey, routerKey } from 'vue-router'
import en from '@/i18n/en-US/index'
import { useNotesStore } from '@/stores/notes-store'
import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import { useDeleteNote } from '@/composables/notes/use-delete-note'
import { useNotesEntryWorkflow } from '@/composables/notes/use-notes-entry-workflow'

type FolderResult = Awaited<
  ReturnType<ReturnType<typeof useNotesStore>['removeFolder']>
>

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

function confirmation(count: number, revision: string): FolderResult {
  return {
    status: 'confirmation-required',
    count,
    revision,
    removedSelection: false
  }
}

function deleted(removedSelection: boolean): FolderResult {
  return { status: 'deleted', count: 0, revision: 'r', removedSelection }
}

/**
 * Mounts both composables with stub dialogs and a stub router.
 * Each dialog answer comes from `answers`; a missing answer keeps the dialog open.
 */
function mount(
  t: TestContext,
  answers: boolean[],
  initialize?: (selection: ReturnType<typeof useNotesSelectionStore>) => void
) {
  const pinia = createPinia()
  const store = useNotesStore(pinia)
  const selection = useNotesSelectionStore(pinia)
  initialize?.(selection)
  store.index = { ...store.index, storageId: 's1', entries: [] }
  const messages: string[] = []
  const notices: string[] = []
  const folders: string[] = []
  const activeFolder = shallowRef<string | null>('a/b')
  let remove!: ReturnType<typeof useDeleteNote>
  let workflow!: ReturnType<typeof useNotesEntryWorkflow>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        remove = useDeleteNote()
        workflow = useNotesEntryWorkflow(store, {
          panel: shallowRef(null),
          activeFolder,
          selectFolder: async path => {
            folders.push(path)
          }
        })
        return () => null
      }
    })
  )
  app.config.globalProperties.$q = {
    dialog({ message }: { message: string }) {
      messages.push(message)
      const answer = answers.shift()
      const handlers = {
        onOk(callback: () => void) {
          if (answer === true) callback()
          return handlers
        },
        onCancel(callback: () => void) {
          if (answer === false) callback()
          return handlers
        }
      }
      return handlers
    },
    notify({ message }: { message: string }) {
      notices.push(message)
    }
  } as never
  app.provide(routerKey, { replace: async () => {} } as never)
  app.provide(routeLocationKey, {
    name: 'notes',
    params: {},
    query: {}
  } as never)
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  t.after(() => app.unmount())
  return {
    store,
    selection,
    remove,
    workflow,
    messages,
    notices,
    folders,
    activeFolder
  }
}

test('a stale revision asks again and sends the newest revision', async t => {
  const env = mount(t, [true, true, true])
  const removeFolder = t.mock.method(
    env.store,
    'removeFolder',
    async () =>
      [confirmation(1, 'r1'), confirmation(3, 'r2'), deleted(false)][
        removeFolder.mock.callCount()
      ]
  )
  assert.deepEqual(await env.remove('a', true), { removedSelection: false })
  assert.deepEqual(
    removeFolder.mock.calls.map(call => call.arguments),
    [['a'], ['a', 'r1'], ['a', 'r2']]
  )
  assert.deepEqual(env.messages.slice(1), [
    'Folder a is not empty (one note). Delete it and its contents?',
    'Folder a is not empty (3 notes). Delete it and its contents?'
  ])
})

test('a folder that became empty asks with the plain folder message', async t => {
  const env = mount(t, [true, true])
  t.mock.method(
    env.store,
    'removeFolder',
    async (_path: string, revision?: string) =>
      revision ? deleted(true) : confirmation(0, 'r1')
  )
  assert.deepEqual(await env.remove('a', true), { removedSelection: true })
  assert.equal(env.messages[1], env.messages[0])
})

test('a cancel on the second step does not delete the folder', async t => {
  const env = mount(t, [true, false])
  const removeFolder = t.mock.method(env.store, 'removeFolder', async () =>
    confirmation(2, 'r1')
  )
  assert.equal(await env.remove('a', true), false)
  assert.equal(removeFolder.mock.callCount(), 1)
  assert.deepEqual(env.notices, [])
})

test('a deleted open folder selects its parent folder', async t => {
  const env = mount(t, [true])
  t.mock.method(env.store, 'removeFolder', async () => deleted(false))
  env.activeFolder.value = 'a/b/c'
  await env.workflow.remove('a/b', true)
  assert.deepEqual(env.folders, ['a'])
  assert.equal(env.workflow.deleting.value, false)
})

test('a delete in progress blocks rename and a second delete', async t => {
  const env = mount(t, [])
  t.mock.method(env.store, 'removeFolder', async () => deleted(false))
  // No answer keeps the confirmation open, so the delete does not end.
  void env.workflow.remove('a', true)
  assert.equal(env.workflow.deleting.value, true)
  env.workflow.rename('a', true)
  await env.workflow.remove('a', true)
  assert.equal(env.workflow.renameTarget.value, null)
  assert.equal(env.messages.length, 1)
})

test('an open rename dialog blocks delete until it closes', async t => {
  const env = mount(t, [])
  env.workflow.rename('x.md', false, true)
  env.workflow.rename('y.md', false)
  assert.deepEqual(env.workflow.renameTarget.value, {
    path: 'x.md',
    folder: false,
    move: true
  })
  await env.workflow.remove('x.md', false)
  assert.equal(env.messages.length, 0)
  env.workflow.closeRename()
  assert.equal(env.workflow.renameTarget.value, null)
})

test('a rename of the open folder or its parent follows the new path', t => {
  const env = mount(t, [])
  env.workflow.renamed('a', 'z')
  assert.deepEqual(env.folders, ['z/b'])
  env.workflow.renamed('a/b', 'a/c')
  env.workflow.renamed('other', 'x')
  assert.deepEqual(env.folders, ['z/b', 'a/c'])
})

test('entering the notes page clears the selection from a previous visit', t => {
  const env = mount(t, [], selection => {
    selection.selection = {
      folder: 'previous',
      items: [{ path: 'previous/folder', folder: true }],
      anchor: { path: 'previous/folder', folder: true }
    }
  })
  assert.deepEqual(env.selection.selection.items, [])
  assert.equal(env.selection.selection.anchor, null)
})

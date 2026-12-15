import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, nextTick, reactive, ref } from 'vue'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useChatTaskName } from '@/composables/use-chat-task-name'
import { useAgentStore } from '@/stores/agent-store'
import { useArtifactDefinitionsStore } from '@/stores/artifact-definitions-store'
import { createChatState } from '@/utils/agent-chat'

// Only setup and unmount run here; this host renders no UI components.
const renderer = createRenderer<object, object>({
  patchProp() {},
  insert() {},
  remove() {},
  setText() {},
  setElementText() {},
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  parentNode: () => null,
  nextSibling: () => null
})

async function settle() {
  await nextTick()
  await nextTick()
}

function harness(t: { after: (fn: () => void) => void }) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const agent = useAgentStore()
  agent.chats.s1 = {
    info: {
      id: 's1',
      presetId: 'pi',
      name: 'Chat',
      status: 'ready',
      reviewId: null,
      autoApprove: false,
      error: null,
      taskIds: []
    },
    chat: createChatState(),
    pendingContext: [],
    error: null,
    reviewStale: false,
    closing: false,
    seq: 1
  }
  agent.order = ['s1']
  const definitions = useArtifactDefinitionsStore().forStore('store')
  for (const id of ['a', 'b']) {
    definitions.taskLabels.set(id, {
      storeId: 'store',
      id,
      version: 1,
      title: id.toUpperCase(),
      description: '',
      links: [],
      tags: [],
      state: 'open',
      createdAt: ''
    })
  }
  const renamed: string[] = []
  agent.renameChat = async (_id, name) => {
    renamed.push(name)
  }
  const questions: { ok: () => void; hidden: boolean }[] = []
  const props = reactive({ chatId: 's1', active: true })
  const app = renderer.createApp({
    setup() {
      useChatTaskName(props, ref('store'))
      return () => null
    }
  })
  app.use(pinia)
  app.use(
    createI18n({
      legacy: false,
      locale: 'en',
      missingWarn: false,
      fallbackWarn: false
    })
  )
  app.provide('_q_', {
    dialog() {
      const question = { ok: () => {}, hidden: false }
      questions.push(question)
      const chain = {
        onOk(fn: () => void) {
          question.ok = fn
          return chain
        },
        onDismiss() {
          return chain
        },
        hide() {
          question.hidden = true
          return chain
        }
      }
      return chain
    }
  })
  app.mount({})
  t.after(() => {
    app.unmount()
    disposePinia(pinia)
  })
  const assign = (id: string | null) => {
    agent.chats.s1!.info.taskIds = id ? [id] : []
  }
  return { props, assign, settle, questions, renamed, definitions }
}

test('removing the task dismisses its rename question and invalidates confirmation', async t => {
  const h = harness(t)
  h.assign('a')
  await h.settle()
  assert.equal(h.questions.length, 1)
  const question = h.questions[0]!
  h.assign(null)
  await h.settle()
  assert.equal(question.hidden, true)
  question.ok()
  assert.deepEqual(h.renamed, [])
})

test('switching away dismisses the question without asking again on return', async t => {
  const h = harness(t)
  h.assign('a')
  await h.settle()
  h.props.active = false
  await h.settle()
  assert.equal(h.questions[0]!.hidden, true)
  h.questions[0]!.ok()
  h.props.active = true
  await h.settle()
  assert.equal(h.questions.length, 1)
  assert.deepEqual(h.renamed, [])
})

test('a title arriving after the tab becomes inactive opens no question', async t => {
  const h = harness(t)
  const gate = Promise.withResolvers<void>()
  h.definitions.resolve = async () => {
    await gate.promise
    h.definitions.taskLabels.set('late', {
      ...h.definitions.taskLabels.get('a')!,
      id: 'late',
      title: 'Late'
    })
  }
  h.assign('late')
  await h.settle()
  h.props.active = false
  await h.settle()
  gate.resolve()
  await h.settle()
  assert.deepEqual(h.questions, [])
})

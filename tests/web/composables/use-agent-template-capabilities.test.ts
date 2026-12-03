import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, defineComponent, nextTick, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia, setActivePinia } from 'pinia'
import en from '@/i18n/en-US/index'
import type { AgentCapabilities, AgentTemplate } from '@/api/types'
import { useAgentCapabilitiesStore } from '@/stores/agent-capabilities-store'
import { useAgentTemplateCapabilities } from '@/composables/use-agent-template-capabilities'

// Exercise setup and watch lifetimes without mounting browser components.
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

function mount(t: TestContext, template = ref<AgentTemplate | null>(null)) {
  setActivePinia(createPinia())
  const store = useAgentCapabilitiesStore()
  t.mock.method(store, 'load', async () => {})
  const open = ref(true)
  const preset = ref<string | null>('a')
  const model = ref<string | null>('a-model')
  const level = ref<string | null>('high')
  let state!: ReturnType<typeof useAgentTemplateCapabilities>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        state = useAgentTemplateCapabilities(
          open,
          template,
          preset,
          model,
          level
        )
        return () => null
      }
    })
  )
  app.use(
    createI18n({
      legacy: false,
      locale: 'en',
      messages: { en },
      missingWarn: false,
      fallbackWarn: false
    })
  )
  app.mount({})
  t.after(() => app.unmount())
  return { state, store, open, preset, model, level }
}

for (const change of ['preset', 'reopen'] as const) {
  test(`a late catalog response cannot change selections after ${change}`, async t => {
    const { state, store, open, preset, model, level } = mount(t)
    const response = Promise.withResolvers<AgentCapabilities>()
    t.mock.method(store, 'refresh', () => response.promise)
    const pending = state.loadModels()
    if (change === 'preset') {
      state.onPresetChange('b')
    } else {
      open.value = false
      await nextTick()
      open.value = true
      await nextTick()
    }
    model.value = 'new-model'
    level.value = 'low'
    response.resolve({ presetId: 'a', updatedAt: null, models: [] })
    await pending
    assert.equal(preset.value, change === 'preset' ? 'b' : 'a')
    assert.equal(model.value, 'new-model')
    assert.equal(level.value, 'low')
  })
}

test('model changes use their own levels and reopening shows the full catalog', async t => {
  const { state, store, open, model, level } = mount(t)
  store.entries.set('a', {
    loading: false,
    refreshing: false,
    error: null,
    data: {
      presetId: 'a',
      updatedAt: null,
      models: [
        {
          value: 'a-model',
          name: 'Alpha',
          levels: [{ value: 'high', name: 'High' }]
        },
        {
          value: 'b-model',
          name: 'Beta',
          levels: [{ value: 'low', name: 'Low' }]
        }
      ]
    }
  })
  state.onModelChange('b-model')
  assert.equal(model.value, 'b-model')
  assert.equal(level.value, 'low')
  open.value = false
  await nextTick()
  open.value = true
  await nextTick()
  assert.equal(state.modelChoices.value.length, 2)
})

test('no levels, unknown levels and required levels remain distinct through model changes', async t => {
  const { state, store, model, level } = mount(t)
  store.entries.set('a', {
    loading: false,
    refreshing: false,
    error: null,
    data: {
      presetId: 'a',
      updatedAt: null,
      models: [
        { value: 'none', name: 'None', levels: [] },
        { value: 'unknown', name: 'Unknown', levels: null },
        {
          value: 'required',
          name: 'Required',
          levels: [{ value: 'high', name: 'High' }]
        }
      ]
    }
  })
  state.onModelChange('none')
  assert.equal(model.value, 'none')
  assert.equal(level.value, null)
  assert.equal(state.launchValid.value, true)
  assert.equal(state.levels.value.state, 'none')
  state.onModelChange('unknown')
  assert.equal(state.levels.value.state, 'unknown')
  assert.equal(level.value, 'high')
  level.value = null
  assert.equal(state.launchValid.value, false)
  state.onModelChange('required')
  assert.equal(level.value, 'high')
  assert.equal(state.launchValid.value, true)
  state.onModelChange(null)
  assert.equal(level.value, null)
  assert.equal(state.launchValid.value, false)
})

test('an edited no-level template waits for known capabilities and survives reopening', async t => {
  const template = ref<AgentTemplate | null>({
    id: 'saved',
    revision: 1,
    name: 'Saved',
    presetId: 'a',
    modelId: 'a-model',
    level: null,
    roles: [],
    isDefaultValidator: false,
    createdAt: '',
    updatedAt: ''
  })
  const { state, store, level, open } = mount(t, template)
  level.value = null
  assert.equal(state.launchValid.value, false)
  store.entries.set('a', {
    loading: false,
    refreshing: false,
    error: null,
    data: {
      presetId: 'a',
      updatedAt: null,
      models: [{ value: 'a-model', name: 'A', levels: [] }]
    }
  })
  assert.equal(state.launchValid.value, true)
  open.value = false
  await nextTick()
  level.value = 'old'
  open.value = true
  await nextTick()
  assert.equal(level.value, null)
  assert.equal(state.launchValid.value, true)
})

test('a saved level belongs only to its saved model', async t => {
  const template = ref<AgentTemplate | null>({
    id: 'saved',
    revision: 1,
    name: 'Saved',
    presetId: 'a',
    modelId: 'a-model',
    level: 'high',
    roles: [],
    isDefaultValidator: false,
    createdAt: '',
    updatedAt: ''
  })
  const { state, store, level } = mount(t, template)
  store.entries.set('a', {
    loading: false,
    refreshing: false,
    error: null,
    data: {
      presetId: 'a',
      updatedAt: null,
      models: [
        {
          value: 'a-model',
          name: 'A',
          levels: [{ value: 'high', name: 'High' }]
        },
        { value: 'b-model', name: 'B', levels: [{ value: 'low', name: 'Low' }] }
      ]
    }
  })
  state.onModelChange('b-model')
  assert.equal(level.value, 'low')
  assert.deepEqual(
    state.levels.value.options.map(option => option.value),
    ['low']
  )
})

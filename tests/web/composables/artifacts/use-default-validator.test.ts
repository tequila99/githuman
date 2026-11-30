import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { AgentTemplate } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useDefaultValidator } from '@/composables/artifacts/use-default-validator'

function template(id: string, isDefaultValidator = true): AgentTemplate {
  return {
    id,
    name: id,
    revision: 1,
    presetId: 'fake',
    modelId: 'm1',
    level: 'high',
    roles: isDefaultValidator ? ['DEFAULT_VALIDATOR'] : [],
    isDefaultValidator,
    createdAt: '',
    updatedAt: ''
  }
}
function setup(t: TestContext, load: () => Promise<void>) {
  setActivePinia(createPinia())
  const store = useAgentTemplateStore()
  t.mock.method(store, 'load', load)
  const open = ref(true)
  const scope = effectScope()
  t.after(() => scope.stop())
  const state = scope.run(() => useDefaultValidator(open))!
  return { store, open, ...state }
}

test('every opening reads the current default and no default leaves manual selection', async t => {
  const { store, open, templateId, defaultId, loading } = setup(
    t,
    async () => {}
  )
  store.templates = [template('default'), template('other', false)]
  assert.equal(loading.value, true)
  await nextTick()
  assert.equal(templateId.value, 'default')
  assert.equal(defaultId.value, 'default')
  assert.equal(loading.value, false)
  templateId.value = 'other'
  open.value = false
  await nextTick()
  store.templates = [template('new')]
  open.value = true
  await nextTick()
  assert.equal(templateId.value, 'new')
  open.value = false
  await nextTick()
  store.templates = []
  open.value = true
  await nextTick()
  assert.equal(templateId.value, null)
})

for (const manual of ['other', null]) {
  test(`a late default never replaces a manual choice of ${manual}`, async t => {
    const response = Promise.withResolvers<void>()
    const { store, templateId, loading } = setup(t, () => response.promise)
    templateId.value = manual
    store.templates = [template('default')]
    response.resolve()
    await nextTick()
    assert.equal(templateId.value, manual)
    assert.equal(loading.value, false)
  })
}

test('the read of a closed form cannot change a reopened form or its loading flag', async t => {
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  let calls = 0
  const { store, open, templateId, loading } = setup(t, () =>
    ++calls === 1 ? first.promise : second.promise
  )
  open.value = false
  await nextTick()
  open.value = true
  await nextTick()
  store.templates = [template('old')]
  first.resolve()
  await nextTick()
  assert.equal(templateId.value, null)
  assert.equal(loading.value, true)
  store.templates = [template('new')]
  second.resolve()
  await nextTick()
  assert.equal(templateId.value, 'new')
  assert.equal(loading.value, false)
})

test('a failed read leaves manual selection even when a default is cached', async t => {
  const state = setup(t, async () => {
    await nextTick()
    state.store.error = 'Read failed'
  })
  state.store.templates = [template('cached')]
  await nextTick()
  await nextTick()
  assert.equal(state.templateId.value, null)
  assert.equal(state.defaultId.value, null)
  assert.equal(state.loading.value, false)
})

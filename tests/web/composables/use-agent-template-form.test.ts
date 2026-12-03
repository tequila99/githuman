import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { ApiRequestError } from '@/api/client'
import type { AgentTemplate } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useAgentTemplateForm } from '@/composables/use-agent-template-form'

const saved: AgentTemplate = {
  id: 'template',
  revision: 3,
  name: 'Review',
  presetId: 'pi',
  modelId: 'm1',
  level: 'high',
  roles: [],
  isDefaultValidator: false,
  createdAt: '',
  updatedAt: ''
}

test('editing saves the displayed revision and selects the result before closing', async t => {
  setActivePinia(createPinia())
  const scope = effectScope()
  t.after(() => scope.stop())
  const open = ref(true)
  const notified: AgentTemplate[] = []
  const form = scope.run(() =>
    useAgentTemplateForm(open, ref(saved), value => notified.push(value))
  )!
  const store = useAgentTemplateStore()
  const update = t.mock.method(store, 'update', async () => ({
    ...saved,
    revision: 4
  }))
  form.name.value = 'Updated'
  form.roles.value = ['DEFAULT_VALIDATOR']
  form.launchValid.value = false
  await form.save()
  assert.equal(update.mock.callCount(), 0)
  form.launchValid.value = true
  await form.save()
  assert.deepEqual(update.mock.calls[0]?.arguments, [
    'template',
    3,
    {
      name: 'Updated',
      presetId: 'pi',
      modelId: 'm1',
      level: 'high',
      roles: ['DEFAULT_VALIDATOR']
    }
  ])
  assert.equal(notified[0]?.revision, 4)
  assert.equal(open.value, false)
})

test('a name conflict preserves the draft and reopening resets it to the saved template', async t => {
  setActivePinia(createPinia())
  const scope = effectScope()
  t.after(() => scope.stop())
  const open = ref(true)
  const form = scope.run(() =>
    useAgentTemplateForm(open, ref(saved), () => assert.fail('must not save'))
  )!
  t.mock.method(useAgentTemplateStore(), 'update', async () => {
    throw new ApiRequestError(
      'Name taken',
      409,
      'GHT_AGENT_TEMPLATE_NAME_TAKEN'
    )
  })
  form.launchValid.value = true
  form.name.value = 'Conflict'
  await form.save()
  assert.equal(form.nameError.value, 'Name taken')
  assert.equal(form.name.value, 'Conflict')
  assert.equal(open.value, true)
  assert.equal(form.busy.value, false)
  open.value = false
  await nextTick()
  open.value = true
  await nextTick()
  assert.equal(form.name.value, 'Review')
  assert.equal(form.nameError.value, null)
})

test('a no-level draft submits explicit null only when its launch fields are valid', async t => {
  setActivePinia(createPinia())
  const scope = effectScope()
  t.after(() => scope.stop())
  const open = ref(true)
  const template = { ...saved, level: null }
  const form = scope.run(() =>
    useAgentTemplateForm(open, ref(template), () => {})
  )!
  const update = t.mock.method(
    useAgentTemplateStore(),
    'update',
    async () => template
  )
  assert.equal(form.level.value, null)
  assert.equal(form.canSubmit.value, false)
  await form.save()
  assert.equal(update.mock.callCount(), 0)
  form.launchValid.value = true
  assert.equal(form.canSubmit.value, true)
  await form.save()
  assert.equal(update.mock.calls[0]?.arguments[2]?.level, null)
  assert.equal(open.value, false)
})

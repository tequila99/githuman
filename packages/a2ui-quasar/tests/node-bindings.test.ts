import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, shallowRef } from 'vue'
import { getValue } from '@a2ui/web_core/reactivity'
import { createA2uiSurfaceController } from '../src/controller.ts'
import { CATALOG_ID } from '../src/catalog.ts'
import { useNodeBindings } from '../src/composables/use-node-bindings.ts'
test('node bindings switch subscriptions, write through and stop with the scope', async () => {
  const controller = createA2uiSurfaceController()
  for (const id of ['a', 'b']) {
    controller.applyMessages({
      version: '1.0',
      createSurface: {
        surfaceId: id,
        catalogId: CATALOG_ID,
        components: [
          {
            id: 'root',
            component: 'TextField',
            label: 'Name',
            value: { '@path': '/name' }
          }
        ],
        dataModel: { name: id }
      }
    })
  }
  const current = shallowRef(getValue(controller.resolver('a')!.rootNode)!)
  const scope = effectScope()
  const bindings = scope.run(() => useNodeBindings(() => current.value))!
  assert.equal(bindings.value('value'), 'a')
  bindings.write('changed')
  assert.equal(
    controller.processor.model.getSurface('a')!.dataModel.get('/name'),
    'changed'
  )
  current.value = getValue(controller.resolver('b')!.rootNode)!
  await nextTick()
  assert.equal(bindings.value('value'), 'b')
  controller.processor.model.getSurface('a')!.dataModel.set('/name', 'ignored')
  assert.equal(bindings.value('value'), 'b')
  scope.stop()
  controller.processor.model
    .getSurface('b')!
    .dataModel.set('/name', 'after disposal')
  assert.equal(bindings.value('value'), 'b')
  controller.dispose()
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UiSurfaces } from '../../../../src/server/services/agent/ui-surfaces.ts'
import { A2UI_BASIC_CATALOG_ID } from '../../../../src/shared/a2ui/constants.ts'
const create = {
  messages: [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's',
        catalogId: A2UI_BASIC_CATALOG_ID,
        components: [{ id: 'root', component: 'Text', text: 'Hello' }]
      }
    }
  ]
}
test('atomic updates, deletion, recreation and clear preserve monotonic revisions', async () => {
  const ui = new UiSurfaces()
  const first = await ui.render(create)
  assert.ok(first.applied)
  const saved = ui.state()
  assert.equal(
    (
      await ui.render({
        messages: [
          {
            version: '1.0',
            updateComponents: {
              surfaceId: 's',
              components: [{ id: 'root', component: 'Bad' }]
            }
          }
        ]
      })
    ).applied,
    false
  )
  assert.deepEqual(ui.state(), saved)
  const deleted = await ui.render({
    messages: [{ version: '1.0', deleteSurface: { surfaceId: 's' } }]
  })
  assert.ok(deleted.applied)
  const recreated = await ui.render(create)
  assert.ok(recreated.applied)
  assert.ok(recreated.revision > deleted.revision)
  ui.clear()
  const next = await ui.render(create)
  assert.ok(next.applied)
  assert.ok(next.revision > recreated.revision)
})
test('budget rejection and concurrent clear never commit', async () => {
  const ui = new UiSurfaces()
  assert.equal((await ui.render(create, () => false)).applied, false)
  assert.deepEqual(ui.state(), [])
  const pending = ui.render(create)
  ui.clear()
  assert.equal((await pending).applied, false)
  assert.deepEqual(ui.state(), [])
})

test('surface count is bounded and actions only match declared action events', async () => {
  const ui = new UiSurfaces()
  for (let i = 0; i < 10; i++) {
    const result = await ui.render({
      messages: [
        {
          version: '1.0',
          createSurface: {
            surfaceId: `s${i}`,
            catalogId: A2UI_BASIC_CATALOG_ID,
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        }
      ]
    })
    assert.ok(result.applied)
  }
  assert.equal((await ui.render(create)).applied, false)
  assert.equal(ui.hasAction('s0', 'root', 'go'), false)
})

test('title can be set, retained and explicitly cleared', async () => {
  const ui = new UiSurfaces()
  assert.ok((await ui.render({ ...create, title: 'Form' })).applied)
  const update = {
    messages: [
      {
        version: '1.0',
        updateDataModel: { surfaceId: 's', path: '/', value: { answer: 42 } }
      }
    ]
  }
  assert.ok((await ui.render(update)).applied)
  assert.equal(ui.get('s')?.title, 'Form')
  assert.ok((await ui.render({ ...update, title: null })).applied)
  assert.equal(ui.get('s')?.title, undefined)
})

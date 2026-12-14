import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyUiMessages } from '../../../../src/server/adapters/a2ui/validate.ts'
import { A2UI_BASIC_CATALOG_ID } from '../../../../src/shared/a2ui/constants.ts'
const create = (
  component: Record<string, unknown> = {
    id: 'root',
    component: 'Text',
    text: 'Hello'
  }
) => [
  {
    version: '1.0',
    createSurface: {
      surfaceId: 's',
      catalogId: A2UI_BASIC_CATALOG_ID,
      components: [component]
    }
  }
]
test('valid surface snapshot uses public model APIs', async () => {
  const result = await applyUiMessages(undefined, create())
  assert.ok('snapshot' in result)
  assert.equal(result.snapshot?.components[0]?.id, 'root')
})
test('invalid components and unsafe media are rejected', async () => {
  for (const component of [
    { id: 'root', component: 'Unknown' },
    { id: 'root', component: 'Text', text: 'a', extra: true },
    { id: 'root', component: 'Column', children: ['missing'] }
  ]) {
    assert.ok('errors' in (await applyUiMessages(undefined, create(component))))
  }
  const cases = JSON.parse(
    readFileSync('packages/a2ui-quasar/tests/urls.json', 'utf8')
  ) as { url: string; image: string | null }[]
  for (const entry of cases) {
    const result = await applyUiMessages(
      undefined,
      create({ id: 'root', component: 'Image', url: entry.url })
    )
    assert.equal('errors' in result, entry.image === null, entry.url)
  }
})
test('one surface and creation lifecycle are enforced', async () => {
  const messages = create()
  assert.ok(
    'errors' in
      (await applyUiMessages(undefined, [
        ...messages,
        {
          version: '1.0',
          updateDataModel: { surfaceId: 'other', path: '/', value: {} }
        }
      ]))
  )
  assert.ok(
    'errors' in
      (await applyUiMessages(undefined, [
        { version: '1.0', deleteSurface: { surfaceId: 's' } }
      ]))
  )
})

test('action context fields are not component references', async () => {
  const result = await applyUiMessages(
    undefined,
    create({
      id: 'root',
      component: 'Button',
      child: 'label',
      action: { event: { name: 'go', context: { content: 'hello' } } }
    }).map(m => ({
      ...m,
      createSurface: {
        ...m.createSurface,
        components: [
          ...m.createSurface.components,
          { id: 'label', component: 'Text', text: 'Go' }
        ]
      }
    }))
  )
  assert.ok('snapshot' in result, JSON.stringify(result))
})
test('depth, component and expanded template budgets reject oversized forms', async () => {
  let nested: unknown = 'a'
  for (let i = 0; i < 20; i++) nested = { value: nested }
  assert.ok(
    'errors' in
      (await applyUiMessages(undefined, [
        {
          version: '1.0',
          createSurface: {
            surfaceId: 's',
            catalogId: A2UI_BASIC_CATALOG_ID,
            dataModel: { nested }
          }
        }
      ]))
  )
  assert.ok(
    'errors' in
      (await applyUiMessages(
        undefined,
        create({ id: 'root', component: 'Text', text: 'a'.repeat(33000) })
      ))
  )
  const result = await applyUiMessages(undefined, [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's',
        catalogId: A2UI_BASIC_CATALOG_ID,
        components: [
          {
            id: 'root',
            component: 'List',
            children: { path: '/items', componentId: 'inner' }
          },
          {
            id: 'inner',
            component: 'List',
            children: { path: 'children', componentId: 'label' }
          },
          { id: 'label', component: 'Text', text: 'a' }
        ],
        dataModel: {
          items: Array.from({ length: 15 }, () => ({
            children: Array.from({ length: 15 }, () => ({}))
          }))
        }
      }
    }
  ])
  assert.ok('errors' in result, JSON.stringify(result))
})

test('data model records are not interpreted as components or RPC', async () => {
  const result = await applyUiMessages(undefined, [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's',
        catalogId: A2UI_BASIC_CATALOG_ID,
        components: [{ id: 'root', component: 'Text', text: 'Hi' }],
        dataModel: {
          record: {
            component: 'Image',
            url: '/my/value',
            callAgentFunction: 'data'
          }
        }
      }
    }
  ])
  assert.ok('snapshot' in result, JSON.stringify(result))
})

test('existing surface roundtrips components and non-object data models', async () => {
  const initial = await applyUiMessages(undefined, create())
  assert.ok('snapshot' in initial && initial.snapshot)
  const updated = await applyUiMessages(initial.snapshot, [
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 's',
        components: [{ id: 'root', component: 'Text', text: 'Updated' }]
      }
    },
    {
      version: '1.0',
      updateDataModel: { surfaceId: 's', path: '/', value: ['retained', 42] }
    }
  ])
  assert.ok('snapshot' in updated && updated.snapshot, JSON.stringify(updated))
  assert.equal(updated.snapshot.components[0]?.text, 'Updated')
  assert.deepEqual(updated.snapshot.dataModel, ['retained', 42])
  const replayed = await applyUiMessages(updated.snapshot, [
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 's',
        components: [{ id: 'root', component: 'Text', text: 'Again' }]
      }
    }
  ])
  assert.ok(
    'snapshot' in replayed && replayed.snapshot,
    JSON.stringify(replayed)
  )
  assert.deepEqual(replayed.snapshot.dataModel, ['retained', 42])
})
test('policy errors identify the offending component property', async () => {
  const result = await applyUiMessages(
    undefined,
    create({ id: 'root', component: 'Image', url: '/unsafe' })
  )
  assert.ok('errors' in result)
  assert.equal(result.errors[0]?.code, 'unsafe_media_url')
  assert.equal(result.errors[0]?.path, '/createSurface/components/0/url')
})

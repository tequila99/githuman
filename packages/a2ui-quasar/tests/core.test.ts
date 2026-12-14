import { test } from 'node:test'
import assert from 'node:assert/strict'
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1'
import { effect, getValue } from '@a2ui/web_core/reactivity'
import {
  ResolvedBinding,
  WritableBinding,
  type ComponentNode
} from '@a2ui/web_core/resolution'
import { JSDOM } from 'jsdom'
import { createQuasarCatalog, CATALOG_ID } from '../src/catalog.ts'
import { createA2uiSurfaceController } from '../src/controller.ts'
import { createTextSanitizer } from '../src/sanitize.ts'
import { classifyImage, A2UI_MAX_DATA_URL_BYTES } from '../src/media-policy.ts'
import { safeHttpUrl } from '../src/url-policy.ts'
import { trapModalFocus } from '../src/modal.ts'
import { collectRenderBudget } from '../src/render-budget.ts'
import { ICONS } from '../src/icons.ts'
function fixture() {
  return {
    version: '1.0' as const,
    createSurface: {
      surfaceId: 's',
      catalogId: CATALOG_ID,
      sendDataModel: true,
      components: [
        {
          id: 'root',
          component: 'Column',
          children: ['input', 'text', 'button']
        },
        {
          id: 'input',
          component: 'TextField',
          label: 'Name',
          value: { '@path': '/x' }
        },
        { id: 'text', component: 'Text', text: { '@path': '/x' } },
        {
          id: 'button',
          component: 'Button',
          child: 'label',
          action: { event: { name: 'save', context: { x: { '@path': '/x' } } } }
        },
        { id: 'label', component: 'Text', text: 'Save' }
      ],
      dataModel: { x: 'first' }
    }
  }
}
test('catalog matches the complete published document', () => {
  assert.deepEqual(createQuasarCatalog().toJson(), basicCatalog.toJson())
  assert.equal(Object.keys(ICONS).length, 59)
})
test('bindings, isolated processors, actions, snapshots and disposal', async () => {
  const actions: unknown[] = []
  const errors: unknown[] = []
  const a = createA2uiSurfaceController({
    onAction: p => {
      actions.push(p)
    },
    onError: e => errors.push(e)
  })
  const b = createA2uiSurfaceController()
  a.applyMessages(fixture())
  b.applyMessages(fixture())
  assert.deepEqual(errors, [])
  const root = getValue(a.resolver('s')!.rootNode)!
  const nodes = getValue(root.props).children as ComponentNode[]
  let changes = 0
  const stop = effect(() => {
    getValue(nodes[1].props)
    changes++
  })
  const binding = getValue(nodes[0].props).value as WritableBinding<string>
  binding.set('second')
  assert.equal(
    (getValue(nodes[1].props).text as ResolvedBinding<string>).value,
    'second'
  )
  assert.equal(b.processor.model.getSurface('s')!.dataModel.get('/x'), 'first')
  assert.equal(changes, 2)
  await a.activate(getValue(nodes[2].props).action)
  assert.equal(actions.length, 1)
  assert.deepEqual((actions[0] as any).context, { x: 'second' })
  assert.deepEqual((actions[0] as any).dataModel, { x: 'second' })
  a.setActionsEnabled(false)
  await a.activate(getValue(nodes[2].props).action)
  assert.equal(actions.length, 1)
  stop()
  binding.set('third')
  assert.equal(changes, 2)
  a.applySnapshot(fixture())
  assert.equal(a.processor.model.getSurface('s')!.dataModel.get('/x'), 'first')
  a.dispose()
  b.dispose()
})
test('reject theme and renderer RPC', () => {
  const errors: unknown[] = []
  const c = createA2uiSurfaceController({ onError: e => errors.push(e) })
  c.applyMessages({
    version: '1.0',
    createSurface: { ...fixture().createSurface, theme: {} }
  } as any)
  c.applyMessages({ callRendererFunction: {} } as any)
  assert.equal(c.processor.model.surfacesMap.size, 0)
  assert.ok(errors.length >= 2)
  c.dispose()
})
test('URL and inline media boundaries', () => {
  for (const url of [
    '/api/git',
    'javascript:alert(1)',
    'blob:x',
    'file:///x',
    '//example.org/x',
    'data:image/svg+xml,x'
  ]) {
    assert.equal(safeHttpUrl(url), null)
    assert.equal(classifyImage(url), null)
  }
  assert.equal(classifyImage('https://example.org/a')?.kind, 'external')
  const prefix = 'data:image/png;base64,'
  for (const delta of [-1, 0, 1]) {
    assert.equal(
      Boolean(
        classifyImage(
          prefix + 'a'.repeat(A2UI_MAX_DATA_URL_BYTES - prefix.length + delta)
        )
      ),
      delta <= 0
    )
  }
})
test('markdown sanitization needs a real DOM', () => {
  const dom = new JSDOM('')
  const sanitize = createTextSanitizer(dom.window)
  const html = sanitize(
    '<script>alert(1)</script><img src=x onerror=alert(1)> ![x](https://a.org/a) [bad](javascript:alert(1)) [ok](https://example.org)'
  )
  assert.ok(!/<(script|img)\b/i.test(html))
  assert.ok(!/href="javascript:/i.test(html))
  assert.match(html, /data-a2ui-href="https:\/\/example.org"/)
  dom.window.close()
})
test('modal traps Tab and restores focus', () => {
  const dom = new JSDOM(
    '<button id="trigger">Open</button><div id="layer" tabindex="-1"><button>A</button><button>B</button></div>'
  )
  const doc = dom.window.document
  const trigger = doc.getElementById('trigger')!
  trigger.focus()
  const layer = doc.getElementById('layer')!
  let closed = false
  const release = trapModalFocus(layer, () => {
    closed = true
  })
  assert.equal(doc.activeElement?.textContent, 'A')
  layer.dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true })
  )
  assert.equal(doc.activeElement?.textContent, 'B')
  layer.dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 'Escape' })
  )
  assert.equal(closed, true)
  release()
  assert.equal(doc.activeElement, trigger)
  dom.window.close()
})
test('render budget counts repeated instances after local model changes', () => {
  const c = createA2uiSurfaceController()
  c.applyMessages({
    version: '1.0',
    createSurface: {
      surfaceId: 's',
      catalogId: CATALOG_ID,
      components: [
        {
          id: 'root',
          component: 'List',
          children: { path: '/items', componentId: 'text' }
        },
        { id: 'text', component: 'Text', text: { '@path': 'name' } }
      ],
      dataModel: { items: [{ name: 'a' }] }
    }
  })
  const root = getValue(c.resolver('s')!.rootNode)
  assert.equal(collectRenderBudget(root).allowed.size, 2)
  c.processor.model.getSurface('s')!.dataModel.set(
    '/items',
    Array.from({ length: 220 }, () => ({ name: 'a' }))
  )
  const budget = collectRenderBudget(root)
  assert.equal(budget.allowed.size, 200)
  assert.equal(budget.exceeded, true)
  c.dispose()
})
test('delete and recreate in one batch replaces the resolver', () => {
  const c = createA2uiSurfaceController()
  c.applyMessages(fixture())
  const old = c.resolver('s')!
  c.applyMessages([
    { version: '1.0', deleteSurface: { surfaceId: 's' } },
    fixture()
  ])
  assert.notEqual(c.resolver('s'), old)
  assert.ok(getValue(c.resolver('s')!.rootNode))
  c.dispose()
})
test('openUrl is local to user activation and isolated between controllers', async () => {
  const urls: string[] = []
  const other: string[] = []
  const c = createA2uiSurfaceController({ onOpenUrl: url => urls.push(url) })
  const d = createA2uiSurfaceController({ onOpenUrl: url => other.push(url) })
  const message = {
    version: '1.0' as const,
    createSurface: {
      surfaceId: 's',
      catalogId: CATALOG_ID,
      components: [
        {
          id: 'root',
          component: 'Button',
          child: 'label',
          action: {
            functionCall: {
              '@call': 'openUrl',
              args: { url: 'https://example.org/' }
            }
          }
        },
        { id: 'label', component: 'Text', text: 'Open' }
      ]
    }
  }
  c.applyMessages(message)
  d.applyMessages(message)
  assert.deepEqual(urls, [])
  await c.activate(getValue(getValue(c.resolver('s')!.rootNode)!.props).action)
  assert.deepEqual(urls, ['https://example.org/'])
  assert.deepEqual(other, [])
  c.dispose()
  d.dispose()
})
test('date bounds normalize date-only limits and timezone offsets', async () => {
  const { isDateInRange } = await import('../src/date-policy.ts')
  assert.equal(isDateInRange('2026-12-14T12:00', undefined, '2026-12-14'), true)
  assert.equal(
    isDateInRange('2026-12-15T00:00', undefined, '2026-12-14'),
    false
  )
  assert.equal(
    isDateInRange('2026-12-14T12:00+03:00', '2026-12-14T10:00Z'),
    false
  )
  assert.equal(isDateInRange('12:00', '10:00', '13:00'), true)
})

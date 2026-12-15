import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DataModel } from '@a2ui/web_core/state'
import { DataContext } from '@a2ui/web_core/resolution'
import { getValue } from '@a2ui/web_core/reactivity'
import { createA2uiSurfaceController } from '../src/controller.ts'
import { CATALOG_ID, createQuasarCatalog } from '../src/catalog.ts'
import { SURFACE_SIZES, surfaceClasses } from '../src/size.ts'
import { dateFieldType, normalizeDateValue } from '../src/date-policy.ts'
import { validationMessages } from '../src/validation-message.ts'
import { labels } from '../src/i18n.ts'

test('compact sizes cover the same tokens as the standalone defaults', () => {
  assert.deepEqual(Object.keys(SURFACE_SIZES.sm), Object.keys(SURFACE_SIZES.md))
  assert.equal(SURFACE_SIZES.md['--a2ui-body-size'], '16px')
  assert.equal(SURFACE_SIZES.md['--a2ui-body-line'], '24px')
  assert.equal(SURFACE_SIZES.md['--a2ui-default-gap'], '8px')
  for (const [name, size] of Object.entries(SURFACE_SIZES.sm)) {
    if (name.endsWith('-size') && !name.includes('icon')) {
      assert.ok(parseFloat(size) <= 14, name)
    }
  }
  assert.ok(Object.values(surfaceClasses({})).every(value => !value))
  assert.equal(surfaceClasses({ size: 'sm' })['a2ui-surface--sm'], true)
  assert.equal(surfaceClasses({ themed: true })['a2ui-surface--themed'], true)
})

test('the formatting locale applies to the complete basic function set', () => {
  const ru = createQuasarCatalog({ formatLocale: 'ru-RU' })
  const en = createQuasarCatalog()
  const invalid = createQuasarCatalog({ formatLocale: 'bad_locale' })
  assert.deepEqual([...ru.functions.keys()], [...en.functions.keys()])
  const context = new DataContext(new DataModel(), '/')
  const args = { value: 1234.5, decimals: 2 }
  assert.equal(
    ru.invoker('formatNumber', args, context),
    new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2 }).format(
      args.value
    )
  )
  assert.match(
    String(ru.invoker('formatCurrency', { ...args, currency: 'RUB' }, context)),
    /234,50.*₽/
  )
  assert.match(
    String(
      ru.invoker(
        'formatDate',
        { value: '2026-12-14T14:30:00+03:00', format: 'MMMM HH:mm' },
        context
      )
    ),
    /декабр.*14:30/i
  )
  assert.equal(
    ru.invoker('pluralize', { value: 3, few: 'дня', other: 'дней' }, context),
    'дня'
  )
  assert.equal(en.invoker('formatNumber', args, context), '1,234.50')
  assert.equal(
    invalid.invoker('formatNumber', args, context),
    en.invoker('formatNumber', args, context)
  )
})

test('native date values and bounds preserve the written wall time', () => {
  const full = '2026-12-14T14:30:55+03:00'
  assert.equal(
    normalizeDateValue(full, dateFieldType(true, true)),
    '2026-12-14T14:30'
  )
  assert.equal(
    normalizeDateValue(full, dateFieldType(true, false)),
    '2026-12-14'
  )
  assert.equal(normalizeDateValue(full, dateFieldType(false, true)), '14:30')
  assert.equal(normalizeDateValue('09:25:10Z', 'time'), '09:25')
  assert.equal(
    normalizeDateValue('2026-12-14', 'datetime-local', 'min'),
    '2026-12-14T00:00'
  )
  assert.equal(
    normalizeDateValue('2026-12-14', 'datetime-local', 'max'),
    '2026-12-14T23:59'
  )
  assert.equal(normalizeDateValue('2026-12-14', 'time', 'max'), '23:59')
  assert.equal(normalizeDateValue('2026-12-14', 'time'), '')
  assert.equal(normalizeDateValue(undefined, 'date'), '')
  assert.equal(normalizeDateValue(full, dateFieldType(false, false)), full)
})

function fixture(surfaceId: string) {
  return {
    version: '1.0' as const,
    createSurface: {
      surfaceId,
      catalogId: CATALOG_ID,
      components: [
        {
          id: 'root',
          component: 'TextField',
          label: 'Name',
          value: { '@path': '/name' },
          '@checks': [
            { condition: { '@path': '/passing' }, message: 'wrong rule' },
            {
              condition: {
                '@call': 'required',
                args: { value: { '@path': '/name' } }
              },
              message: 'Validation failed'
            },
            { condition: { '@path': '/warning' }, message: 'warning' },
            { condition: { '@path': '/failed' } }
          ]
        }
      ],
      dataModel: {
        name: '',
        passing: true,
        warning: { valid: false, severity: 'warning' },
        failed: { valid: false, message: 'upstream' }
      }
    }
  }
}

test('messages follow the failed rules and touched fields stay within one surface', () => {
  const controller = createA2uiSurfaceController()
  controller.applyMessages([fixture('a'), fixture('b')])
  const node = getValue(controller.resolver('a')!.rootNode)!
  const other = getValue(controller.resolver('b')!.rootNode)!
  const messages = () =>
    validationMessages(
      node,
      (getValue(node.props).validationErrors as string[]).length,
      labels('ru').invalid
    )
  assert.deepEqual(messages(), ['Validation failed', 'Проверьте значение'])
  assert.equal(messages()[0], 'Validation failed')
  assert.equal(controller.wasTouched(node), false)
  controller.touch(node)
  controller.applyMessages({
    version: '1.0',
    updateDataModel: { surfaceId: 'a', path: '/name', value: 'OK' }
  })
  assert.deepEqual(messages(), ['Проверьте значение'])
  assert.equal(controller.wasTouched(node), true)
  assert.equal(controller.wasTouched(other, true), false)
  controller.applySnapshot(fixture('a'))
  assert.equal(
    controller.wasTouched(getValue(controller.resolver('a')!.rootNode)!, true),
    false
  )
  controller.dispose()
})

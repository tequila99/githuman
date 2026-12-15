import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Value } from '@sinclair/typebox/value'
import { readFileSync } from 'node:fs'
import {
  UiRenderBody,
  UiActionContextItem
} from '../../../src/shared/a2ui/schemas.ts'
import { A2UI_AGENT_INSTRUCTIONS } from '../../../src/shared/a2ui/agent-instructions.ts'
test('UI schemas reject malformed and oversized message lists', () => {
  assert.equal(Value.Check(UiRenderBody, { messages: [] }), false)
  assert.equal(
    Value.Check(UiRenderBody, {
      messages: Array.from({ length: 21 }, () => ({}))
    }),
    false
  )
  assert.equal(Value.Check(UiRenderBody, { messages: [{}], title: '' }), false)
  assert.equal(Value.Check(UiActionContextItem, { kind: 'ui-action' }), false)
})
test('generated instructions contain the exact upstream catalog and versions match', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const renderer = JSON.parse(
    readFileSync('packages/a2ui-quasar/package.json', 'utf8')
  )
  assert.equal(
    pkg.dependencies['@a2ui/web_core'],
    renderer.dependencies['@a2ui/web_core']
  )
  const catalog = JSON.parse(
    readFileSync(
      'node_modules/@a2ui/web_core/src/v1_0/schemas/catalogs/basic/catalog.json',
      'utf8'
    )
  )
  assert.match(
    A2UI_AGENT_INSTRUCTIONS,
    /formatDate displays the time as written/
  )
  assert.match(
    A2UI_AGENT_INSTRUCTIONS,
    /without an offset is interpreted as UTC/
  )
  assert.ok(A2UI_AGENT_INSTRUCTIONS.endsWith(JSON.stringify(catalog)))
})

test('generated instructions match current limits and catalog', () => {
  execFileSync(process.execPath, [
    'scripts/generate-a2ui-instructions.mjs',
    '--check'
  ])
})

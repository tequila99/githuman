import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createRenderer,
  defineComponent,
  shallowRef,
  type MaybeRefOrGetter
} from 'vue'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/en-US/index'
import { useWikiSidebar } from '@/composables/wiki/use-wiki-sidebar'
import type { WikiPageSummary } from '@/api/types'

// Exercise the derived lists without a browser DOM.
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

function page(
  slug: string,
  overrides: Partial<WikiPageSummary> = {}
): WikiPageSummary {
  return {
    slug,
    title: slug,
    type: 'concept',
    system: false,
    valid: true,
    tags: [],
    updated: null,
    ...overrides
  }
}

function mount(pages: MaybeRefOrGetter<readonly WikiPageSummary[]>) {
  let state!: ReturnType<typeof useWikiSidebar>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        state = useWikiSidebar(pages)
        return () => null
      }
    })
  )
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  return state
}

test('system pages come first, then type groups, then invalid pages', () => {
  const pages = shallowRef([
    page('entity', { type: 'entity' }),
    page('log', { system: true }),
    page('answer', { type: 'answer' }),
    page('index', { system: true }),
    page('broken', { valid: false }),
    page('concept', { type: 'concept' }),
    page('log-2026-01-01', { system: true })
  ])
  const { groups } = mount(() => pages.value)

  assert.deepEqual(
    groups.value.map(group => group.key),
    ['system', 'concept', 'entity', 'answer', 'invalid']
  )
  assert.deepEqual(
    groups.value[0]?.pages.map(item => item.slug),
    ['index', 'log', 'log-2026-01-01']
  )
  assert.equal(groups.value.at(-1)?.label, 'Invalid page')
})

test('the page groups follow reactive inputs', () => {
  const pages = shallowRef([page('first')])
  const state = mount(pages)

  assert.deepEqual(
    state.groups.value.map(group => group.key),
    ['concept']
  )

  pages.value = [page('second', { type: 'source' })]
  assert.deepEqual(
    state.groups.value.map(group => group.key),
    ['source']
  )
})

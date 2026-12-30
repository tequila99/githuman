import type { TestContext } from 'node:test'
import { createRenderer, defineComponent } from 'vue'
import { createI18n } from 'vue-i18n'
import { createPinia } from 'pinia'
import { Notify } from 'quasar'
import en from '@/i18n/en-US/index'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useWikiIngest } from '@/composables/wiki/use-wiki-ingest'

// A renderer supplies setup and lifecycle for user-flow tests.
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

/** Mounts the ingest dialog composable with its own Pinia. */
export function mountWikiIngest(t: TestContext) {
  // Node has no Notify plugin; the start toast is not under test here.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the SSR build types have no writable create
  const notify = Notify as unknown as { create: unknown }
  const create = notify.create
  notify.create = () => () => {}
  t.after(() => {
    notify.create = create
  })
  const pinia = createPinia()
  const store = useWikiOperationsStore(pinia)
  t.mock.method(useWikiStore(pinia), 'refresh', async () => {})
  t.mock.method(useAgentTemplateStore(pinia), 'load', async () => {})
  let form!: ReturnType<typeof useWikiIngest>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        form = useWikiIngest()
        return () => null
      }
    })
  )
  app.use(pinia)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount({})
  t.after(() => app.unmount())
  return { store, form }
}

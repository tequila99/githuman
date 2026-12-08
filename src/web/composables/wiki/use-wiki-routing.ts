import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  enqueueWorkspaceNavigation,
  useWorkspaceNavigation
} from '@/composables/use-workspace-navigation'
import { usePreviewStore } from '@/stores/windows/preview-store'
import type { useWikiStore } from '@/stores/wiki-store'
import type { WikiLinkTarget } from '@/utils/markdown'

/** A route without a slug selects the wiki folder; with a slug it opens a page. */
export function pageRoute(
  wikiId: string,
  slug?: string,
  heading?: string | null
) {
  return {
    name: 'wiki-page',
    params: slug ? { wikiId, slug } : { wikiId },
    ...(heading ? { hash: '#' + encodeURIComponent(heading) } : {})
  }
}

/** Route helpers and URL synchronization of the wiki page. */
export function useWikiRouting(store: ReturnType<typeof useWikiStore>) {
  const route = useRoute()
  const router = useRouter()
  const preview = usePreviewStore()
  const workspace = useWorkspaceNavigation()

  function param(name: string): string | null {
    const value = route.params[name]
    return typeof value === 'string' && value ? value : null
  }
  function wikiLink(target: string, heading: string | null): WikiLinkTarget {
    const id = store.wikiId ?? ''
    return {
      href: router.resolve(pageRoute(id, target, heading)).href,
      resolved: store.validSlugs.has(target)
    }
  }
  function openWiki(id: string) {
    void router.push(pageRoute(id))
  }
  /** In the narrow workspace a chosen page also shows the content pane (ADR 0081). */
  function openPage(slug: string, wikiId?: string, heading?: string | null) {
    const id = wikiId ?? store.wikiId
    if (!id) return
    void enqueueWorkspaceNavigation(router, () => ({
      ...pageRoute(id, slug, heading),
      query: workspace.narrow.value ? { uiPane: 'content' } : {}
    }))
  }
  function openSnapshot(file: string) {
    if (!store.wikiId) return
    preview.open(
      'markdown',
      { type: 'wiki-snapshot', wikiId: store.wikiId, file },
      { title: file }
    )
  }

  watch(
    () => [param('wikiId'), param('slug')] as const,
    ([wikiId, slug]) => {
      void store.open(wikiId, wikiId ? slug : null)
    },
    { immediate: true }
  )
  // Without a selected wiki the first folder opens, so the section is never empty by accident.
  watch(
    () => [store.loaded, store.wikis.length] as const,
    () => {
      const first = store.wikis[0]
      if (store.loaded && !param('wikiId') && first) {
        void router.replace(pageRoute(first.id))
      }
    },
    { immediate: true }
  )

  return { wikiLink, openWiki, openPage, openSnapshot }
}

import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useI18n } from 'vue-i18n'
import { WIKI_PAGE_TYPES } from '../../../shared/wiki/constants.ts'
import type { Wiki, WikiPageSummary } from '@/api/types'

export interface WikiPageGroup {
  key: string
  label: string
  pages: WikiPageSummary[]
}

/** Derived lists of the wiki sidebar: catalog options and grouped pages. */
export function useWikiSidebar(
  wikis: MaybeRefOrGetter<readonly Wiki[]>,
  pages: MaybeRefOrGetter<readonly WikiPageSummary[]>
) {
  const { t } = useI18n()
  const options = computed(() =>
    toValue(wikis).map(wiki => ({ value: wiki.id, label: wiki.name }))
  )
  // System pages first, then one group per type, then invalid files.
  const groups = computed<WikiPageGroup[]>(() => {
    const all = toValue(pages)
    const result: WikiPageGroup[] = []
    // index first, then log, then log archives by name.
    const system = all
      .filter(page => page.system && page.valid)
      .sort((a, b) =>
        a.slug === 'index'
          ? -1
          : b.slug === 'index'
            ? 1
            : a.slug.localeCompare(b.slug)
      )
    if (system.length) {
      result.push({ key: 'system', label: t('wiki.system'), pages: system })
    }
    for (const type of WIKI_PAGE_TYPES) {
      const typed = all.filter(
        page => !page.system && page.valid && page.type === type
      )
      if (typed.length) {
        result.push({
          key: type,
          label: t(`wiki.types.${type}`),
          pages: typed
        })
      }
    }
    const invalid = all.filter(page => !page.valid)
    if (invalid.length) {
      result.push({ key: 'invalid', label: t('wiki.invalid'), pages: invalid })
    }
    return result
  })
  return { options, groups }
}

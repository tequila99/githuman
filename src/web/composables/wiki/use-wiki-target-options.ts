import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import type { Wiki } from '@/api/types'

/** Checkbox options for wiki target selection. */
export function useWikiTargetOptions(wikis: MaybeRefOrGetter<readonly Wiki[]>) {
  return computed(() =>
    toValue(wikis).map(wiki => ({ label: wiki.name, value: wiki.id }))
  )
}

import { computed, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'
import { WIKI_DEFAULT_NEW_PAGE_LIMIT } from '../../../shared/wiki/constants.ts'
import type { Wiki, WikiLanguage } from '@/api/types'
import { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'
import { requestAttempt, type RequestAttempt } from '@/utils/request-attempt'

export function useWikiForm(wiki: MaybeRefOrGetter<Wiki | null>) {
  const source = computed(() => toValue(wiki))
  const store = useWikiStore()
  const name = shallowRef('')
  const description = shallowRef('')
  const instructions = shallowRef('')
  const language = shallowRef<WikiLanguage>('ru')
  const limit = shallowRef<number | string>(WIKI_DEFAULT_NEW_PAGE_LIMIT)
  const busy = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const canSubmit = computed(() => !busy.value && Boolean(name.value.trim()))
  // Keep the opened revision until reset, so refreshes cannot overwrite concurrent edits.
  let target: Wiki | null = null
  // Reuse the request ID after a failed create with the same fields.
  let attempt: RequestAttempt | null = null

  function reset() {
    target = source.value
    name.value = target?.name ?? ''
    description.value = target?.description ?? ''
    instructions.value = target?.instructions ?? ''
    language.value = target?.language ?? 'ru'
    limit.value = target?.newPageLimit ?? WIKI_DEFAULT_NEW_PAGE_LIMIT
    error.value = null
    attempt = null
  }

  async function persist(): Promise<Wiki> {
    const input = {
      name: name.value.trim(),
      description: description.value.trim(),
      instructions: instructions.value,
      newPageLimit: Number(limit.value)
    }
    if (target) {
      return store.update(target.id, {
        ...input,
        expectedRevision: target.revision
      })
    }
    const body = { ...input, language: language.value }
    attempt = requestAttempt(attempt, body)
    const created = await store.create({
      ...body,
      requestId: attempt.requestId
    })
    attempt = null
    return created
  }

  async function save(): Promise<Wiki | null> {
    if (!canSubmit.value) return null
    busy.value = true
    error.value = null
    try {
      return await persist()
    } catch (cause) {
      error.value = errorMessage(cause)
      return null
    } finally {
      busy.value = false
    }
  }

  return {
    name,
    description,
    instructions,
    language,
    limit,
    busy,
    error,
    canSubmit,
    reset,
    save
  }
}

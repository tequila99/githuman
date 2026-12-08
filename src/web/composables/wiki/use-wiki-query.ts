import { computed, ref, watch } from 'vue'
import { useTimeout } from 'quasar'
import { useI18n } from 'vue-i18n'
import { isTerminalOperationState } from '../../../shared/wiki/operation-state'
import { useWikiOperationCancel } from './use-wiki-operation-cancel'
import { useWikiStartNotice } from './use-wiki-operation-notices'
import { useLibrarianChoice } from './use-librarian-choice'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { usePreviewStore } from '@/stores/windows/preview-store'
import type { WikiOperation } from '@/api/types'

/**
 * State and actions of the wiki question dialog. The question runs in the
 * background: the dialog hides after the question and opens again with the
 * answer (ADR 0157).
 */
export function useWikiQuery() {
  const { t } = useI18n()
  const wikis = useWikiStore()
  const store = useWikiOperationsStore()
  const preview = usePreviewStore()
  const notifyStarted = useWikiStartNotice()
  const confirmCancel = useWikiOperationCancel()
  const question = ref('')
  const selected = ref<string[]>([])
  const saveTargets = ref<string[]>([])
  const busy = ref(false)
  const open = computed(() => store.dialog && store.dialogKind === 'query')
  const {
    templateId,
    presetId,
    template,
    shownPresetId,
    presetOptions,
    choice
  } = useLibrarianChoice(open)
  const operation = computed(() => store.operation)
  const active = computed(
    () =>
      operation.value !== null &&
      !isTerminalOperationState(operation.value.state)
  )
  const answer = computed(() =>
    operation.value?.kind === 'query' ? operation.value.answer : null
  )
  const canAsk = computed(() => !busy.value && question.value.trim().length > 0)
  const title = computed(() => {
    if (operation.value?.kind === 'save_answer') return t('wiki.query.saving')
    if (operation.value) return t(`wiki.query.states.${operation.value.state}`)
    return t('wiki.query.title')
  })
  const expired = ref(false)
  const { registerTimeout, removeTimeout } = useTimeout()
  watch(
    answer,
    value => {
      removeTimeout()
      expired.value = false
      if (!value) return
      registerTimeout(
        () => {
          expired.value = true
        },
        Math.max(0, Date.parse(value.expiresAt) - Date.now())
      )
    },
    { immediate: true }
  )

  /** Runs one answer of the user; the dialog hides when the librarian goes on. */
  async function background(run: () => Promise<WikiOperation | null>) {
    busy.value = true
    try {
      const next = await run()
      if (next && next.state !== 'awaiting_choice') {
        store.hide()
        notifyStarted(next)
      }
    } finally {
      busy.value = false
    }
  }

  function ask() {
    if (!canAsk.value) return Promise.resolve()
    return background(() => store.ask(question.value, selected.value))
  }
  function choose() {
    const picked = choice.value
    if (!picked) return Promise.resolve()
    return background(async () =>
      (await store.choose(picked)) ? store.operation : null
    )
  }
  function save() {
    if (!saveTargets.value.length) return Promise.resolve()
    return background(() => store.saveAnswer(saveTargets.value))
  }
  function cancel() {
    if (operation.value) confirmCancel(operation.value.id)
  }
  function close() {
    store.hide()
  }

  watch(open, isOpen => {
    if (!isOpen) return
    void wikis.refresh()
    if (store.selectedId) return
    question.value = ''
    selected.value = []
    saveTargets.value = []
    presetId.value = null
  })
  watch(
    () => operation.value?.id,
    () => {
      const current = operation.value
      if (!current || !open.value) return
      presetId.value = current.presetId ?? null
      templateId.value = current.launch?.templateId ?? null
      saveTargets.value = [...current.wikiIds]
    }
  )
  // The answer opens in the shared preview window, not in a chat-shaped dialog.
  watch(
    () => [open.value, operation.value?.id, answer.value?.hash] as const,
    ([isOpen, id, hash]) => {
      if (!isOpen || !id || !hash) return
      preview.open(
        'markdown',
        { type: 'wiki-answer', operationId: id },
        { title: t('wiki.query.title') }
      )
    }
  )

  return {
    open,
    operation,
    answer,
    expired,
    active,
    busy,
    question,
    selected,
    saveTargets,
    templateId,
    presetId,
    template,
    shownPresetId,
    presetOptions,
    choice,
    canAsk,
    title,
    ask,
    choose,
    cancel,
    save,
    close
  }
}

import { isTerminalOperationState } from '../../../shared/wiki/operation-state'
import { useWikiOperationCancel } from './use-wiki-operation-cancel'
import { useWikiStartNotice } from './use-wiki-operation-notices'
import { useLibrarianChoice } from './use-librarian-choice'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { uid } from 'quasar'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiTargetOptions } from '@/composables/wiki/use-wiki-target-options'
import type { WikiOperation } from '@/api/types'

/**
 * State, derived values and actions of the wiki ingest dialog. Each answer of
 * the user hides the dialog: the librarian works in the background and the
 * menu shows it (ADR 0157).
 */
export function useWikiIngest() {
  const { t } = useI18n()
  const templates = useAgentTemplateStore()
  const wikis = useWikiStore()
  const store = useWikiOperationsStore()
  const notifyStarted = useWikiStartNotice()
  const confirmCancel = useWikiOperationCancel()
  const targets = ref<string[]>([])
  const auto = ref(false)
  const busy = ref(false)
  const open = computed(() => store.dialog && store.dialogKind === 'ingest')
  const {
    templateId,
    presetId,
    template,
    shownPresetId,
    presetOptions,
    choice
  } = useLibrarianChoice(computed(() => open.value && !store.selectedId))
  const newWikiName = ref('')
  const newWiki = ref(false)
  const operation = computed(() => store.operation)
  const active = computed(
    () =>
      operation.value !== null &&
      !isTerminalOperationState(operation.value.state)
  )
  const wikiOptions = useWikiTargetOptions(() => wikis.wikis)
  const canStart = computed(
    () => !busy.value && (auto.value || targets.value.length > 0)
  )
  const title = computed(() =>
    operation.value
      ? t(`wiki.ingest.states.${operation.value.state}`)
      : t('wiki.ingest.title')
  )

  /** Runs one answer of the user; the dialog hides when the librarian goes on. */
  async function answer(run: () => Promise<WikiOperation | null>) {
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

  function start() {
    if (!canStart.value) return Promise.resolve()
    return answer(() =>
      store.start({
        requestId: uid(),
        ...(auto.value ? { auto: true } : { wikiIds: targets.value })
      })
    )
  }
  function decideLibrarian() {
    const selected = choice.value
    if (!selected) return Promise.resolve()
    return answer(async () =>
      (await store.choose(selected)) ? store.operation : null
    )
  }
  function confirmTargets() {
    const current = operation.value
    if (!current) return Promise.resolve()
    return answer(async () =>
      (await store.confirmTargets({
        wikiIds: targets.value,
        ...(newWiki.value && newWikiName.value.trim()
          ? {
              newWiki: {
                requestId: uid(),
                name: newWikiName.value.trim(),
                language: current.routeProposal?.newWiki?.language ?? 'en'
              }
            }
          : {})
      }))
        ? store.operation
        : null
    )
  }
  function cancel() {
    if (operation.value) confirmCancel(operation.value.id)
  }
  function close() {
    store.hide()
  }

  function reset() {
    targets.value = []
    auto.value = false
    newWiki.value = false
    newWikiName.value = ''
    presetId.value = null
  }
  function hydrate(next: WikiOperation) {
    const proposal = next.routeProposal
    if (proposal) {
      targets.value = [...proposal.wikiIds]
      newWiki.value = proposal.newWiki !== null
      newWikiName.value = proposal.newWiki?.name ?? ''
    }
    presetId.value = next.presetId ?? null
    templateId.value = next.launch?.templateId ?? null
  }

  // A hidden operation keeps the targets and the librarian that the user chose.
  type Draft = {
    state: string
    targets: string[]
    templateId: string | null
    presetId: string | null
    newWiki: boolean
    newWikiName: string
  }
  const drafts = new Map<string, Draft>()
  let draftId: string | null = null
  let draftState = ''
  function saveDraft() {
    if (!draftId) return
    drafts.set(draftId, {
      state: draftState,
      targets: [...targets.value],
      templateId: templateId.value,
      presetId: presetId.value,
      newWiki: newWiki.value,
      newWikiName: newWikiName.value
    })
  }
  watch(
    () => [open.value, store.selectedId] as const,
    ([isOpen, id]) => {
      saveDraft()
      if (!isOpen) return
      void wikis.refresh()
      void templates.load()
      if (!id) {
        draftId = null
        reset()
        return
      }
      if (id !== draftId) {
        const draft = drafts.get(id)
        reset()
        if (draft) {
          targets.value = [...draft.targets]
          templateId.value = draft.templateId
          presetId.value = draft.presetId
          newWiki.value = draft.newWiki
          newWikiName.value = draft.newWikiName
        } else if (operation.value) {
          hydrate(operation.value)
        }
        draftId = id
        draftState = operation.value?.state ?? ''
      }
    },
    { immediate: true }
  )
  watch(
    () => operation.value?.state,
    (state, previous) => {
      if (state && store.selectedId === draftId) draftState = state
      if (
        state === 'awaiting_targets' &&
        previous !== state &&
        operation.value &&
        drafts.get(operation.value.id)?.state !== 'awaiting_targets'
      ) {
        hydrate(operation.value)
      }
      if (state && isTerminalOperationState(state) && store.selectedId) {
        drafts.delete(store.selectedId)
      }
    }
  )

  return {
    open,
    operation,
    active,
    busy,
    targets,
    auto,
    newWiki,
    newWikiName,
    templateId,
    presetId,
    template,
    shownPresetId,
    presetOptions,
    wikiOptions,
    choice,
    canStart,
    title,
    start,
    decideLibrarian,
    confirmTargets,
    cancel,
    close
  }
}

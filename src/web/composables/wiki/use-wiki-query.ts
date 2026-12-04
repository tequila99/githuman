import { computed, onBeforeUnmount, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { presetOptions as buildPresetOptions } from '@/utils/agent-preset-options'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiQueryStore } from '@/stores/wiki-query-store'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useDefaultRoleTemplate } from '@/composables/use-default-role-template'
import { DEFAULT_LIBRARIAN_ROLE, type AgentStartChoice } from '@/api/types'

// Terminal states stop polling.
const TERMINAL_STATES = ['completed', 'failed', 'cancelled', 'interrupted']

/** State, actions and citation links of the wiki question dialog. */
export function useWikiQuery() {
  const { t } = useI18n()
  const agent = useAgentStore()
  const templates = useAgentTemplateStore()
  const wikis = useWikiStore()
  const store = useWikiQueryStore()
  const preview = usePreviewStore()
  const question = ref('')
  const selected = ref<string[]>([])
  const saveTargets = ref<string[]>([])
  const busy = ref(false)
  const { templateId } = useDefaultRoleTemplate(
    toRef(store, 'dialog'),
    DEFAULT_LIBRARIAN_ROLE
  )
  const presetId = ref<string | null>(null)
  const operation = computed(() => store.operation)
  const active = computed(
    () =>
      operation.value !== null &&
      !TERMINAL_STATES.includes(operation.value.state)
  )
  const answer = computed(() =>
    operation.value?.kind === 'query' ? operation.value.answer : null
  )
  const template = computed(() => templates.byId(templateId.value))
  const shownPresetId = computed(
    () => template.value?.presetId ?? presetId.value
  )
  const presetOptions = computed(() =>
    buildPresetOptions(agent.presets, t('agent.unavailable'))
  )
  const choice = computed<AgentStartChoice | null>(() => {
    if (
      !agent.presets.some(
        item => item.id === shownPresetId.value && item.available
      )
    ) {
      return null
    }
    if (template.value) {
      return {
        templateId: template.value.id,
        templateRevision: template.value.revision
      }
    }
    return templateId.value === null && presetId.value
      ? { presetId: presetId.value }
      : null
  })
  const canAsk = computed(() => !busy.value && question.value.trim().length > 0)
  const title = computed(() => {
    if (operation.value?.kind === 'save_answer') {
      return t('wiki.query.saving')
    }
    if (operation.value) return t(`wiki.query.states.${operation.value.state}`)
    return t('wiki.query.title')
  })
  const expired = ref(false)
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    answer,
    value => {
      if (expiryTimer) clearTimeout(expiryTimer)
      expiryTimer = undefined
      expired.value = false
      if (!value) return
      const delay = Math.max(0, Date.parse(value.expiresAt) - Date.now())
      expiryTimer = setTimeout(() => {
        expired.value = true
      }, delay)
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    if (expiryTimer) clearTimeout(expiryTimer)
  })

  async function ask() {
    if (!canAsk.value) return
    busy.value = true
    try {
      await store.ask(question.value, selected.value)
    } finally {
      busy.value = false
    }
  }
  async function choose() {
    if (!choice.value) return
    busy.value = true
    try {
      await store.choose(choice.value)
    } finally {
      busy.value = false
    }
  }
  async function cancel() {
    busy.value = true
    try {
      await store.cancel()
    } finally {
      busy.value = false
    }
  }
  async function save() {
    if (!saveTargets.value.length) return
    await store.save(saveTargets.value)
  }
  async function close() {
    if (active.value && operation.value?.kind === 'query') await cancel()
    store.close()
  }

  // The wiki:operation event refreshes the operation, see MainLayout.
  watch(
    () => store.dialog,
    open => {
      if (!open) return
      void wikis.refresh()
      question.value = ''
      selected.value = []
      saveTargets.value = []
      presetId.value = null
    }
  )
  watch(
    () => operation.value?.id,
    () => {
      const current = operation.value
      if (!current) return
      presetId.value = current.presetId ?? null
      templateId.value = current.launch?.templateId ?? null
      saveTargets.value = [...current.wikiIds]
    }
  )
  // The answer opens in the shared preview window, not in a chat-shaped dialog.
  watch(
    () => [operation.value?.id, answer.value?.hash] as const,
    ([id, hash]) => {
      if (!id || !hash) return
      preview.open(
        'markdown',
        { type: 'wiki-answer', operationId: id },
        { title: t('wiki.query.title') }
      )
    }
  )

  return {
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

import { computed, onBeforeUnmount, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useInterval } from 'quasar'
import { presetOptions as buildPresetOptions } from '@/utils/agent-preset-options'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useDefaultRoleTemplate } from '@/composables/use-default-role-template'
import { useWikiTargetOptions } from '@/composables/wiki/use-wiki-target-options'
import {
  DEFAULT_LIBRARIAN_ROLE,
  type AgentStartChoice,
  type WikiOperation
} from '@/api/types'

// Poll interval of an active ingest operation.
const POLL_INTERVAL_MS = 1500
// Terminal states stop polling and show the final result.
const TERMINAL_STATES = ['completed', 'failed', 'cancelled', 'interrupted']

/** State, derived values and actions of the wiki ingest dialog. */
export function useWikiIngest() {
  const { t } = useI18n()
  const agent = useAgentStore()
  const templates = useAgentTemplateStore()
  const wikis = useWikiStore()
  const store = useWikiOperationsStore()
  const targets = ref<string[]>([])
  const auto = ref(false)
  const busy = ref(false)
  const { templateId } = useDefaultRoleTemplate(
    toRef(store, 'dialog'),
    DEFAULT_LIBRARIAN_ROLE
  )
  const presetId = ref<string | null>(null)
  const newWikiName = ref('')
  const newWiki = ref(false)
  const operation = computed(() => store.operation)
  const active = computed(
    () =>
      operation.value !== null &&
      !TERMINAL_STATES.includes(operation.value.state)
  )
  const template = computed(() => templates.byId(templateId.value))
  const shownPresetId = computed(
    () => template.value?.presetId ?? presetId.value
  )
  const presetOptions = computed(() =>
    buildPresetOptions(agent.presets, t('agent.unavailable'))
  )
  const wikiOptions = useWikiTargetOptions(() => wikis.wikis)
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
  const canStart = computed(
    () => !busy.value && (auto.value || targets.value.length > 0)
  )
  const title = computed(() =>
    operation.value
      ? t(`wiki.ingest.states.${operation.value.state}`)
      : t('wiki.ingest.title')
  )

  async function start() {
    if (!canStart.value) return
    busy.value = true
    try {
      await store.start({
        requestId: crypto.randomUUID(),
        ...(auto.value ? { auto: true } : { wikiIds: targets.value })
      })
    } finally {
      busy.value = false
    }
  }
  async function decideLibrarian() {
    if (!choice.value) return
    busy.value = true
    try {
      await store.choose(choice.value)
    } finally {
      busy.value = false
    }
  }
  async function confirmTargets() {
    if (!operation.value) return
    busy.value = true
    try {
      await store.confirmTargets({
        wikiIds: targets.value,
        ...(newWiki.value && newWikiName.value.trim()
          ? {
              newWiki: {
                requestId: crypto.randomUUID(),
                name: newWikiName.value.trim(),
                language:
                  operation.value.routeProposal?.newWiki?.language ?? 'en'
              }
            }
          : {})
      })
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
  async function close() {
    if (active.value) await cancel()
    store.close()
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

  const { registerInterval, removeInterval } = useInterval()
  watch(
    () => store.dialog,
    open => {
      if (open) {
        registerInterval(() => {
          const current = operation.value
          if (current && active.value) void store.loadOperation(current.id)
        }, POLL_INTERVAL_MS)
      } else {
        removeInterval()
      }
      if (!open) return
      reset()
      void wikis.refresh()
    }
  )
  onBeforeUnmount(removeInterval)
  watch(
    () => operation.value?.id,
    id => {
      if (operation.value && id) hydrate(operation.value)
    }
  )

  return {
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

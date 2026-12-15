import { computed, watch, type Ref } from 'vue'
import { useQuasar, type DialogChainObject } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import { useArtifactDefinitionsStore } from '@/stores/artifact-definitions-store'
import { useNotifyError } from '@/composables/use-notify-error'
import { chatNameForTaskChange, type ChatTask } from '@/utils/chat-task-name'

/**
 * Keeps the chat name in line with its first task (ADR 0163). A new task
 * gives a question in the active chat; a removed task gives the service name
 * back. The task at mount is the start point, so a page load asks nothing.
 */
export function useChatTaskName(
  props: { chatId: string; active: boolean },
  storeId: Ref<string | null>
) {
  const $q = useQuasar()
  const { t } = useI18n()
  const notifyError = useNotifyError()
  const agent = useAgentStore()
  const definitions = useArtifactDefinitionsStore()
  const info = computed(() => agent.chats[props.chatId]?.info)
  // Only the server list: the task editor shows a draft before it is saved.
  const firstTaskId = computed(() => info.value?.taskIds?.[0] ?? null)
  const eligible = computed(() => {
    const current = info.value
    return Boolean(
      props.active &&
      current &&
      current.kind === undefined &&
      !current.reserved &&
      !current.hasInitialContext
    )
  })
  let question: DialogChainObject | undefined

  function knownTitle(id: string): string | undefined {
    return storeId.value
      ? definitions.forStore(storeId.value).taskLabels.get(id)?.title
      : undefined
  }

  async function loadTitle(id: string): Promise<string | undefined> {
    const known = knownTitle(id)
    if (known) return known
    try {
      const store = storeId.value
        ? definitions.forStore(storeId.value)
        : await definitions.current()
      await store.resolve('task', id)
      return store.taskLabels.get(id)?.title
    } catch {
      // Without the title there is nothing to offer.
      return undefined
    }
  }

  const initial = firstTaskId.value
  let previous: ChatTask | null = initial
    ? { id: initial, title: knownTitle(initial) ?? '' }
    : null

  function rename(name: string): void {
    agent.renameChat(props.chatId, name).catch((err: unknown) => {
      notifyError(t('agent.tasks.renameFailed'), err)
    })
  }

  function ask(
    current: string,
    name: string,
    several: boolean,
    isCurrent: () => boolean
  ): void {
    question?.hide()
    const message = t('agent.tasks.renameMessage', { current, name })
    const own = $q.dialog({
      title: t('agent.tasks.renameTitle'),
      message: several ? `${message} ${t('agent.tasks.renameFirst')}` : message,
      ok: { label: t('agent.tasks.renameYes'), flat: true, noCaps: true },
      cancel: { label: t('agent.tasks.renameNo'), flat: true, noCaps: true }
    })
    question = own
    own
      .onOk(() => {
        if (isCurrent()) rename(name)
      })
      // A hidden question is dismissed after the next one opens.
      .onDismiss(() => {
        if (question === own) question = undefined
      })
  }

  // The change comes from the session list, also after MCP tasks.activate.
  watch([firstTaskId, eligible], async ([nextId], _before, onCleanup) => {
    let valid = true
    const isCurrent = () =>
      valid && eligible.value && firstTaskId.value === nextId
    onCleanup(() => {
      valid = false
      question?.hide()
      question = undefined
    })
    const before = previous
    previous = nextId ? { id: nextId, title: knownTitle(nextId) ?? '' } : null
    if (!eligible.value) return
    let next: ChatTask | null = null
    if (!nextId && before && !before.title) {
      // The removed task is compared by its title, which may not be loaded yet.
      before.title = (await loadTitle(before.id)) ?? ''
      if (!isCurrent()) return
    }
    if (nextId) {
      const title = await loadTitle(nextId)
      // The task changed again while the title loaded.
      if (!title || !isCurrent()) return
      next = { id: nextId, title }
      if (previous?.id === nextId) previous.title = title
    }
    const current = agent.chats[props.chatId]?.info
    if (!current) return
    const change = chatNameForTaskChange({
      previous: before,
      next,
      currentName: current.name,
      presetTitle:
        agent.presets.find(preset => preset.id === current.presetId)?.title ??
        current.presetId,
      taken: agent.list
        .filter(other => other.info.id !== props.chatId)
        .map(other => other.info.name)
    })
    if (change?.action === 'ask') {
      ask(
        current.name,
        change.name,
        (current.taskIds?.length ?? 0) > 1,
        isCurrent
      )
    } else if (change?.action === 'reset') {
      rename(change.name)
    }
  })

  // A removed task is compared by its title, so the title is kept when it loads.
  watch(
    () => (firstTaskId.value ? knownTitle(firstTaskId.value) : undefined),
    title => {
      if (title && previous?.id === firstTaskId.value) previous.title = title
    },
    { immediate: true }
  )
}

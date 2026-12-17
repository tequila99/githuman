import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import type { AgentConfigOption } from '@/api/types'
import {
  nextOptionValue,
  optionByCategory,
  splitComposerOptions
} from '@/utils/agent-config'
import { useNotifyError } from './use-notify-error'

export function useAgentComposerConfig(chatId: MaybeRefOrGetter<string>) {
  const store = useAgentStore()
  const { t } = useI18n()
  const notifyError = useNotifyError()
  const entry = computed(() => store.chats[toValue(chatId)])
  const options = computed(() => entry.value?.chat.config ?? [])
  const status = computed(() => entry.value?.chat.status ?? 'closed')
  const split = computed(() => splitComposerOptions(options.value))
  const modelOption = computed(() => split.value.model)
  const levelOption = computed(() => split.value.level)
  const menuOptions = computed(() => split.value.menu)
  // Shift+Tab cycles the mode, also when the mode is in the menu.
  const modeOption = computed(() => optionByCategory(options.value, 'mode'))
  const settingsLocked = computed(() => status.value !== 'ready')

  async function changeConfig(
    option: AgentConfigOption,
    value: string | boolean
  ) {
    try {
      await store.setConfig(option.id, value, toValue(chatId))
    } catch (err) {
      notifyError(t('agent.config.failed', { name: option.name }), err)
    }
  }

  /** Shift+Tab in the input: the next mode. */
  function cycleMode() {
    const option = modeOption.value
    if (!option || settingsLocked.value) return
    const next = nextOptionValue(option)
    if (next !== undefined) void changeConfig(option, next)
  }

  return {
    modelOption,
    levelOption,
    modeOption,
    menuOptions,
    settingsLocked,
    changeConfig,
    cycleMode
  }
}

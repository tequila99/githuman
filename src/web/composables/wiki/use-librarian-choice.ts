import { computed, ref, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { presetOptions as buildPresetOptions } from '@/utils/agent-preset-options'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useDefaultRoleTemplate } from '@/composables/use-default-role-template'
import { DEFAULT_LIBRARIAN_ROLE, type AgentStartChoice } from '@/api/types'

/**
 * Librarian choice of a wiki dialog: the librarian template by default, or
 * another template or preset. The choice is null while the agent is unavailable.
 */
export function useLibrarianChoice(open: Ref<boolean>) {
  const { t } = useI18n()
  const agent = useAgentStore()
  const templates = useAgentTemplateStore()
  const { templateId } = useDefaultRoleTemplate(open, DEFAULT_LIBRARIAN_ROLE)
  const presetId = ref<string | null>(null)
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
  return {
    templateId,
    presetId,
    template,
    shownPresetId,
    presetOptions,
    choice
  }
}

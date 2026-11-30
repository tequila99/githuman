import { computed, ref, watch, type Ref } from 'vue'
import { ApiRequestError } from '@/api/client'
import type { AgentTemplate, AgentTemplateRole } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { errorMessage } from '@/utils/error-message'

// This server code identifies a conflicting active template name.
const NAME_TAKEN_CODE = 'GHT_AGENT_TEMPLATE_NAME_TAKEN'

/** Owns a template draft, its validation errors, and its save request. */
export function useAgentTemplateForm(
  open: Ref<boolean>,
  template: Ref<AgentTemplate | null>,
  onSaved: (template: AgentTemplate) => void
) {
  const agent = useAgentStore()
  const store = useAgentTemplateStore()
  let original: AgentTemplate | null = null
  const name = ref('')
  const roles = ref<AgentTemplateRole[]>([])
  const presetId = ref<string | null>(null)
  const modelId = ref<string | null>(null)
  const level = ref<string | null>(null)
  const busy = ref(false)
  const nameError = ref<string | null>(null)
  const error = ref<string | null>(null)
  const launchValid = ref(true)
  const canSubmit = computed(
    () =>
      name.value.trim() !== '' &&
      presetId.value !== null &&
      modelId.value !== null &&
      level.value !== null &&
      level.value !== '' &&
      launchValid.value
  )
  watch(
    open,
    isOpen => {
      if (!isOpen) return
      const current = template.value
      original = current
      name.value = current?.name ?? ''
      roles.value = [...(current?.roles ?? [])]
      presetId.value =
        current?.presetId ??
        agent.presets.find(preset => preset.available)?.id ??
        null
      modelId.value = current?.modelId ?? null
      level.value = current?.level ?? null
      nameError.value = null
      error.value = null
    },
    { immediate: true }
  )

  async function save() {
    if (busy.value || !canSubmit.value) return
    const { value: preset } = presetId
    const { value: model } = modelId
    const { value: levelValue } = level
    if (preset === null || model === null || levelValue === null) return
    busy.value = true
    nameError.value = null
    error.value = null
    const input = {
      name: name.value,
      presetId: preset,
      modelId: model,
      roles: roles.value,
      level: levelValue
    }
    try {
      const saved = original
        ? await store.update(original.id, original.revision, input)
        : await store.create(input)
      onSaved(saved)
      open.value = false
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.code === NAME_TAKEN_CODE) {
        nameError.value = errorMessage(cause)
      } else {
        error.value = errorMessage(cause)
        // A stale or deleted template needs a fresh list before the next try.
        void store.load()
      }
    } finally {
      busy.value = false
    }
  }

  return {
    name,
    roles,
    presetId,
    modelId,
    level,
    launchValid,
    busy,
    nameError,
    error,
    canSubmit,
    save
  }
}

import { computed, onMounted, ref, type Ref } from 'vue'
import { MAX_AGENT_TEMPLATES, type AgentTemplate } from '@/api/types'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { errorMessage } from '@/utils/error-message'

/** Coordinates template selection, editing, and list mutations. */
export function useAgentTemplatePicker(selected: Ref<string | null>) {
  const agent = useAgentStore()
  const store = useAgentTemplateStore()
  const formOpen = ref(false)
  const editing = ref(false)
  const actionError = ref<string | null>(null)

  const options = computed(() =>
    store.templates.map(template => {
      const preset = agent.presets.find(item => item.id === template.presetId)
      return {
        value: template.id,
        isDefaultValidator: template.isDefaultValidator,
        label: template.name,
        caption: `${preset?.title ?? template.presetId} · ${template.modelId} · ${template.level}`
      }
    })
  )
  const current = computed(() => store.byId(selected.value))
  const atLimit = computed(() => store.templates.length >= MAX_AGENT_TEMPLATES)

  onMounted(() => {
    void store.load()
  })

  function create() {
    editing.value = false
    formOpen.value = true
  }
  function edit() {
    editing.value = true
    formOpen.value = true
  }
  /** A new template is chosen at once, so the user does not pick it again. */
  function onSaved(template: { id: string }) {
    selected.value = template.id
    actionError.value = null
  }
  async function refresh() {
    actionError.value = null
    await store.load()
    // A template that disappeared cannot stay chosen.
    if (selected.value !== null && !store.byId(selected.value)) {
      selected.value = null
    }
  }
  async function remove(template: AgentTemplate) {
    try {
      await store.remove(template.id, template.revision)
      selected.value = null
      actionError.value = null
    } catch (cause) {
      actionError.value = errorMessage(cause)
      await store.load()
    }
  }
  const error = computed(() => actionError.value ?? store.error)
  return {
    formOpen,
    editing,
    options,
    current,
    atLimit,
    error,
    create,
    edit,
    onSaved,
    refresh,
    remove
  }
}

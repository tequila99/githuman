<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { uniqueChatName } from '@/api/types'
import AgentContextChip from './AgentContextChip.vue'
import AgentTemplatePicker from './AgentTemplatePicker.vue'

const { t } = useI18n()
const store = useAgentStore()
const templateStore = useAgentTemplateStore()
const { presets, newChatDialog, creating, error } = storeToRefs(store)

const open = computed({
  get: () => newChatDialog.value.open,
  set: value => {
    if (!value) store.closeNewChatDialog()
  }
})

// The agent that the user picked by hand. A chosen template does not change it.
const presetId = ref<string | null>(null)
const templateId = ref<string | null>(null)
const name = ref('')
// Until the user types a name, it follows the chosen agent ("pi", "pi 2", …).
const nameEdited = ref(false)

const presetOptions = computed(() =>
  presets.value.map(p => ({
    value: p.id,
    label: p.available ? p.title : `${p.title} (${t('agent.unavailable')})`,
    disable: !p.available
  }))
)
const template = computed(() => templateStore.byId(templateId.value))
// A chosen template fixes the agent; resetting it brings the manual pick back.
const shownPresetId = computed(() => template.value?.presetId ?? presetId.value)
const chosen = computed(
  () => presets.value.find(p => p.id === shownPresetId.value) ?? null
)

function suggestedName(): string {
  return chosen.value
    ? uniqueChatName(
        chosen.value.title,
        store.list.map(entry => entry.info.name)
      )
    : ''
}

watch(open, isOpen => {
  if (!isOpen) return
  presetId.value =
    presets.value.find(p => p.id === presetId.value && p.available)?.id ??
    presets.value.find(p => p.available)?.id ??
    null
  templateId.value = null
  nameEdited.value = false
  name.value = suggestedName()
  error.value = null
  void templateStore.load()
})
watch(shownPresetId, () => {
  if (!nameEdited.value) name.value = suggestedName()
})

const canCreate = computed(() =>
  templateId.value === null
    ? presetId.value !== null
    : template.value !== null && chosen.value?.available === true
)

async function create() {
  if (!canCreate.value || creating.value) return
  const current = template.value
  const choice = current
    ? { templateId: current.id, templateRevision: current.revision }
    : { presetId: presetId.value ?? '' }
  try {
    await store.createChat(
      choice,
      name.value.trim() || suggestedName(),
      newChatDialog.value.context
    )
    store.closeNewChatDialog()
  } catch {
    // The reason is in `error`, shown in the dialog. The name and the context stay.
    if (current) {
      // The template may be changed or deleted: read the list again so the user can fix it.
      await templateStore.load()
      if (!templateStore.byId(current.id)) templateId.value = null
    }
  }
}
</script>

<template>
  <q-dialog v-model="open">
    <q-card class="agent-new-chat">
      <q-form @submit.prevent="create">
        <q-card-section class="text-h6">
          {{ t('agent.newChat.title') }}
        </q-card-section>
        <q-card-section class="column q-gutter-y-md q-pt-none">
          <q-input
            v-model="name"
            autofocus
            dense
            outlined
            maxlength="60"
            :label="t('agent.newChat.name')"
            @update:model-value="nameEdited = true"
          />
          <AgentTemplatePicker
            v-model="templateId"
            :label="t('agent.newChat.template')"
            :disable="creating"
          />
          <q-select
            :model-value="shownPresetId"
            dense
            outlined
            emit-value
            map-options
            :disable="template !== null"
            :label="t('agent.newChat.agent')"
            :hint="
              template !== null
                ? t('agent.newChat.agentFromTemplate')
                : undefined
            "
            :options="presetOptions"
            @update:model-value="presetId = $event"
          />
          <div v-if="newChatDialog.context.length > 0">
            <div class="text-caption text-grey-6 q-mb-xs">
              {{ t('agent.newChat.context') }}
            </div>
            <AgentContextChip
              v-for="(item, i) in newChatDialog.context"
              :key="i"
              :item="item"
            />
          </div>
          <div v-if="error" class="text-negative text-caption">{{ error }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            v-close-popup
            flat
            no-caps
            :label="t('agent.newChat.cancel')"
          />
          <q-btn
            type="submit"
            color="primary"
            unelevated
            no-caps
            :loading="creating"
            :disable="!canCreate"
            :label="t('agent.newChat.create')"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.agent-new-chat {
  width: 380px;
  max-width: 92vw;
}
</style>

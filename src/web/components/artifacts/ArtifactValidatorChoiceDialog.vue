<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEventListener } from 'quasar'
import { apiGet, apiPost } from '@/api/client'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'
import AgentPresetSelect from '@/components/agent/AgentPresetSelect.vue'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'
import type { PendingValidatorChoice } from '../../../shared/artifacts/types'
import type { AgentStartChoice } from '../../../shared/agent-templates/types'

const { t } = useI18n()
const agent = useAgentStore()
const templates = useAgentTemplateStore()
const requests = shallowRef<PendingValidatorChoice[]>([])
const request = computed(() => requests.value[0])
const requester = computed(() => {
  const id = request.value?.sessionId
  return id ? (agent.chats[id]?.info.name ?? id) : ''
})
const presetId = ref<string | null>(null)
const templateId = ref<string | null>(null)
const error = ref('')
const busy = ref(false)
const template = computed(() => templates.byId(templateId.value))
const shownPresetId = computed(() => template.value?.presetId ?? presetId.value)
const options = computed(() =>
  agent.presets.map(preset => ({
    value: preset.id,
    label: preset.available
      ? preset.title
      : `${preset.title} (${t('agent.unavailable')})`,
    disable: !preset.available
  }))
)
const selection = computed<AgentStartChoice | null>(() => {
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
const refresh = singleFlight(async () => {
  try {
    requests.value = await apiGet<PendingValidatorChoice[]>(
      '/api/artifact-validator-choices'
    )
  } catch (cause) {
    error.value = errorMessage(cause)
  }
})

watch(
  () => agent.artifactActionsVersion,
  () => void refresh(),
  { immediate: true }
)
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'visible') void refresh()
})
watch(
  () => request.value?.id,
  () => {
    templateId.value = null
    presetId.value = request.value?.presetId ?? null
    error.value = ''
    if (request.value) void templates.load()
  }
)

async function decide(choice: AgentStartChoice | null) {
  const current = request.value
  if (!current || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await apiPost(`/api/artifact-validator-choices/${current.id}`, { choice })
  } catch (cause) {
    if (request.value?.id === current.id) error.value = errorMessage(cause)
    if (choice && 'templateId' in choice) void templates.load()
  } finally {
    await refresh()
    busy.value = false
  }
}
</script>

<template>
  <q-dialog :model-value="Boolean(request)" persistent>
    <q-card v-if="request" class="validator-choice">
      <q-form @submit.prevent="selection && decide(selection)">
        <q-card-section class="text-h6">{{
          t('artifacts.validatorChoice.title')
        }}</q-card-section>
        <q-card-section class="column q-gutter-y-md q-pt-none">
          <div class="text-caption">
            {{
              t('artifacts.validatorChoice.package', {
                id: request.changeSetId,
                version: request.version
              })
            }}
          </div>
          <div class="text-caption">{{
            t('artifacts.validatorChoice.requester', { name: requester })
          }}</div>
          <div v-if="request.reason" role="alert" class="text-negative">{{
            request.reason
          }}</div>
          <AgentTemplatePicker
            v-model="templateId"
            :label="t('agent.newChat.template')"
            :disable="busy"
          />
          <AgentPresetSelect
            :model-value="shownPresetId"
            :options="options"
            :disable="busy || template !== null"
            @update:model-value="presetId = $event"
          />
          <div v-if="error" role="alert" class="text-negative">{{ error }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            flat
            no-caps
            :disable="busy"
            :label="t('agent.newChat.cancel')"
            @click="decide(null)"
          />
          <q-btn
            type="submit"
            color="primary"
            unelevated
            no-caps
            :loading="busy"
            :disable="!selection"
            :label="t('artifacts.validatorChoice.start')"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.validator-choice {
  width: 420px;
  max-width: 92vw;
}
</style>

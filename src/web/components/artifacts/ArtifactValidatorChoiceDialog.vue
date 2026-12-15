<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { presetOptions as buildPresetOptions } from '@/utils/agent-preset-options'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { errorMessage } from '@/utils/error-message'
import { requestPlacement } from '@/utils/request-placement'
import { useValidatorChoiceStore } from '@/stores/validator-choice-store'
import { useChatRequestToast } from '@/composables/use-chat-request-toast'
import AgentPresetSelect from '@/components/agent/AgentPresetSelect.vue'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'
import type { AgentStartChoice } from '@/api/types'

const { t } = useI18n()
const agent = useAgentStore()
const templates = useAgentTemplateStore()
const choices = useValidatorChoiceStore()
// A request of a shown chat is answered in that chat; one of a closed chat is dead.
const request = computed(() =>
  choices.requests.find(
    item => requestPlacement(agent, item.sessionId, 'hold') === 'global'
  )
)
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
  buildPresetOptions(agent.presets, t('agent.unavailable'))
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
// Requests that already told a hidden chat about them; one toast per request.
const announced = new Set<string>()
const toChat = useChatRequestToast()
watch(
  () =>
    choices.requests.filter(
      item => requestPlacement(agent, item.sessionId, 'hold') === 'chat'
    ),
  inChat => {
    for (const item of inChat) {
      if (announced.has(item.id)) continue
      announced.add(item.id)
      toChat(item.sessionId)
    }
  },
  { immediate: true }
)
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
    await choices.decide(current.id, choice)
  } catch (cause) {
    if (request.value?.id === current.id) error.value = errorMessage(cause)
    if (choice && 'templateId' in choice) void templates.load()
  } finally {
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
          <div
            v-if="error || choices.error"
            role="alert"
            class="text-negative"
            >{{ error || choices.error }}</div
          >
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

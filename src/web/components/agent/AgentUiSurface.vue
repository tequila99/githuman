<script setup lang="ts">
import { defineAsyncComponent, onErrorCaptured, shallowRef } from 'vue'
import { mdiRobotOutline } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { A2uiActionPayload } from '@tequila99/a2ui-quasar'
import type { UiChatItem } from '@/utils/agent-chat'
import { errorMessage } from '@/utils/error-message'
const AgentUiRenderer = defineAsyncComponent(
  () => import('./AgentUiRenderer.vue')
)
const props = defineProps<{
  item: UiChatItem
  actionsEnabled: boolean
  actionsDisabledHint: string
  onAction: (payload: A2uiActionPayload, revision: number) => Promise<void>
}>()
const { t } = useI18n()
const error = shallowRef('')
const pendingUrl = shallowRef('')
function reset() {
  pendingUrl.value = ''
  error.value = ''
}
function openUrl(value: string) {
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return
    }
    pendingUrl.value = url.href
  } catch {
    /* Invalid URLs cannot be opened. */
  }
}
function confirmUrl() {
  const url = pendingUrl.value
  pendingUrl.value = ''
  if (url) window.open(url, '_blank', 'noopener,noreferrer')
}
async function action(payload: A2uiActionPayload, revision: number) {
  error.value = ''
  try {
    await props.onAction(payload, revision)
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}
onErrorCaptured(cause => {
  error.value = errorMessage(cause)
  return false
})
</script>
<template>
  <section class="agent-ui-surface">
    <header class="agent-ui-surface__header"
      ><q-icon :name="mdiRobotOutline" class="app-icon-neutral" />
      {{ t('agent.ui.heading') }} <span>{{ item.title }}</span></header
    >
    <div v-if="error" role="alert" class="text-negative q-pa-sm">{{
      error
    }}</div>
    <div v-if="pendingUrl" class="agent-ui-surface__url q-pa-sm">
      <p>{{ t('agent.ui.openUrl') }}</p
      ><p>{{ pendingUrl }}</p>
      <q-btn flat no-caps :label="t('agent.ui.confirm')" @click="confirmUrl" />
      <q-btn
        flat
        no-caps
        :label="t('agent.ui.cancel')"
        @click="pendingUrl = ''"
      />
    </div>
    <div class="q-pa-sm">
      <AgentUiRenderer
        :item="item"
        :actions-enabled="actionsEnabled"
        :actions-disabled-hint="actionsDisabledHint"
        :on-action="action"
        :on-open-url="openUrl"
        :on-error="message => (error = message)"
        :on-reset="reset"
      />
    </div>
  </section>
</template>

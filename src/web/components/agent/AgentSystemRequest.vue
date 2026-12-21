<script setup lang="ts">
import { defineAsyncComponent, onErrorCaptured, shallowRef, watch } from 'vue'
import { mdiShieldCheckOutline } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { A2uiActionPayload } from '@tequila99/a2ui-quasar'
import { ApiRequestError } from '@/api/client'
import type { ChatSystemRequest } from '@/composables/use-chat-system-requests'
import { errorMessage } from '@/utils/error-message'
import {
  SystemRequestExpiredError,
  SystemRequestNotConfirmedError,
  SystemRequestPartialScopeError,
  SystemRequestResolvedError,
  SystemRequestStaleError
} from '@/utils/system-requests/surface'

// The server refuses a decision that another tab or a restart already made.
const RESOLVED_STATUSES: readonly number[] = [409, 410]
const AgentSystemRequestRenderer = defineAsyncComponent(
  () => import('./AgentSystemRequestRenderer.vue')
)

// A system request is built by the host from server state. It takes no
// `UiChatItem`: an agent cannot create or change this block (ADR 0169).
const props = defineProps<{ request: ChatSystemRequest }>()
const { t } = useI18n()
const busy = shallowRef(false)
const error = shallowRef('')
// Another place may have answered; the card stays until the next list read drops it.
const resolved = shallowRef(false)

watch(
  () => props.request.key,
  () => {
    resolved.value = false
  }
)

async function action(payload: A2uiActionPayload) {
  if (busy.value || resolved.value) return
  busy.value = true
  error.value = ''
  resolved.value = false
  try {
    await props.request.perform(
      payload.name,
      (payload.context ?? {}) as Record<string, unknown>
    )
  } catch (cause) {
    if (
      cause instanceof SystemRequestResolvedError ||
      (cause instanceof ApiRequestError &&
        RESOLVED_STATUSES.includes(cause.status))
    ) {
      resolved.value = true
    } else if (cause instanceof SystemRequestNotConfirmedError) {
      error.value = t('agent.systemRequest.lifecycle.pick')
    } else if (cause instanceof SystemRequestPartialScopeError) {
      error.value = t('agent.systemRequest.lifecycle.partial')
    } else if (cause instanceof SystemRequestExpiredError) {
      error.value = t('agent.systemRequest.lifecycle.expired')
    } else if (cause instanceof SystemRequestStaleError) {
      error.value = t('agent.systemRequest.stale')
    } else {
      error.value = `${t('agent.systemRequest.failed')} ${errorMessage(cause)}`
    }
  } finally {
    busy.value = false
  }
}
onErrorCaptured(cause => {
  error.value = errorMessage(cause)
  return false
})
</script>
<template>
  <section
    class="agent-system-request"
    role="group"
    :aria-label="t('agent.systemRequest.heading')"
  >
    <header class="agent-system-request__header"
      ><q-icon :name="mdiShieldCheckOutline" class="app-icon-neutral" />
      {{ t('agent.systemRequest.heading') }}</header
    >
    <div v-if="resolved" class="q-pa-sm text-caption" role="status">{{
      t('agent.systemRequest.resolvedElsewhere')
    }}</div>
    <div v-if="error" role="alert" class="text-negative q-pa-sm">{{
      error
    }}</div>
    <div v-if="!resolved" class="q-pa-sm">
      <AgentSystemRequestRenderer
        :request-key="request.key"
        :messages="request.messages"
        :actions-enabled="!busy"
        :on-action="action"
        :on-error="message => (error = message)"
      />
    </div>
  </section>
</template>
<style scoped>
.agent-system-request {
  border: 1px solid rgba(128, 128, 128, 0.3);
  border-left: 3px solid var(--q-primary);
  border-radius: 4px;
  background: var(--diff-header-bg);
  font-size: 12px;
}
.agent-system-request__header {
  padding: 4px 10px 0;
  font-size: 11px;
  opacity: 0.7;
}
</style>

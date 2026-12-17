<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BusMessage, BusPreview } from '@/api/types'
import { apiGet } from '@/api/client'
import { useNotifyError } from '@/composables/use-notify-error'
import { useAgentStore } from '@/stores/agent-store'

const props = defineProps<{
  message: BusPreview
  chatId: string
  time: string
}>()
const { t } = useI18n()
const notifyError = useNotifyError()
const store = useAgentStore()
const body = ref<string | null>(null)
const loading = ref(false)
const incoming = computed(
  () => props.message.recipientSessionId === props.chatId
)

// A closed chat leaves the store; its session ID still identifies it.
function chatName(sessionId: string): string {
  return store.chats[sessionId]?.info.name ?? sessionId
}

async function readBody() {
  loading.value = true
  try {
    const message = await apiGet<BusMessage>(
      `/api/agent/bus/messages/${encodeURIComponent(props.message.id)}`
    )
    body.value = message.body
  } catch (error) {
    notifyError(t('agent.bus.readFailed'), error)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <article class="agent-bus-message q-ma-sm q-pa-sm">
    <div class="text-caption">
      {{ t(incoming ? 'agent.bus.incoming' : 'agent.bus.outgoing') }} ·
      {{ message.type }} · <span class="agent-item-time">{{ time }}</span>
    </div>
    <div class="text-caption"
      >{{ chatName(message.senderSessionId) }} →
      {{ chatName(message.recipientSessionId) }}</div
    >
    <div class="text-caption">{{ t('agent.bus.dataOnly') }}</div>
    <div v-if="message.askState" class="text-caption">{{
      t(`agent.bus.askState.${message.askState}`)
    }}</div>
    <pre>{{ body ?? message.body }}</pre>
    <q-btn
      v-if="message.truncated && body === null"
      flat
      dense
      no-caps
      :loading="loading"
      :label="t('agent.bus.readBody')"
      @click="readBody"
    />
    <div class="text-caption">{{ message.uri }}</div>
    <div class="text-caption"
      >{{ t('agent.bus.chain') }}: {{ message.chainId }}</div
    >
  </article>
</template>

<style scoped>
.agent-bus-message {
  border: 1px solid var(--q-separator-color, rgba(128, 128, 128, 0.3));
  border-radius: 6px;
  overflow-wrap: anywhere;
}
pre {
  white-space: pre-wrap;
  font: inherit;
}
</style>

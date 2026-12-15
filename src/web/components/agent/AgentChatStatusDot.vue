<script setup lang="ts">
import OperationStatusDot from '@/components/OperationStatusDot.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentChatEntry } from '@/utils/agent-chat'
import { agentChatStatus } from '@/utils/agent-chat-status'
import { useChatsWithSystemRequests } from '@/composables/use-chat-system-requests'

const props = defineProps<{ entry: AgentChatEntry }>()
const waiting = useChatsWithSystemRequests()
const { t } = useI18n()

/** What the chat wants from the user, most pressing first. */
const state = computed(() =>
  agentChatStatus(props.entry.chat, waiting.value.has(props.entry.info.id))
)

const label = computed(() =>
  state.value === 'attention'
    ? t('agent.chats.needsAnswer')
    : t(`agent.status.${props.entry.chat.status}`)
)
</script>

<template>
  <OperationStatusDot :state="state" :label="label" />
</template>

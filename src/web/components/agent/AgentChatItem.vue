<script setup lang="ts">
import { computed } from 'vue'
import { useAgentStore } from '@/stores/agent-store'
import { buildUiAction } from '@/utils/ui-action'
import type { A2uiActionPayload } from '@tequila99/a2ui-quasar'
import { ApiRequestError } from '@/api/client'
import AgentUiSurface from './AgentUiSurface.vue'
import { useI18n } from 'vue-i18n'
import type { ChatItem } from '@/utils/agent-chat'
import { formatTime } from '@/utils/date'
import AgentBusMessage from './AgentBusMessage.vue'
import AgentUserMessage from './AgentUserMessage.vue'
import AgentAssistantMessage from './AgentAssistantMessage.vue'
import AgentToolCard from './AgentToolCard.vue'
import AgentThoughtMessage from './AgentThoughtMessage.vue'
import AgentAutoApprovedMessage from './AgentAutoApprovedMessage.vue'
import AgentErrorMessage from './AgentErrorMessage.vue'

const props = defineProps<{
  item: ChatItem
  chatId: string
  /** Offer to continue only after the error that ended the turn. */
  canContinue?: boolean
}>()
const { t } = useI18n()
const store = useAgentStore()
// Agent UI surfaces have no time: their frame is fixed by ADR 0166.
const time = computed(() =>
  props.item.kind === 'ui' ? '' : formatTime(props.item.at)
)
const actionsEnabled = computed(() => store.canSendAction(props.chatId))
const actionsDisabledHint = computed(() =>
  t(`agent.ui.${store.actionDisabledReason(props.chatId) ?? 'unavailable'}`)
)
async function sendAction(payload: A2uiActionPayload, revision: number) {
  if (props.item.kind !== 'ui') return
  const action = buildUiAction(
    payload,
    revision,
    props.item.snapshot?.sendDataModel ?? false,
    name => t('agent.ui.action', { name })
  )
  try {
    const sent = await store.send(action.text, [action.context], props.chatId, {
      includePending: false
    })
    if (!sent) throw new Error(actionsDisabledHint.value)
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409) {
      const key = error.code === 'GHT_AGENT_UI_STALE' ? 'stale' : 'conflict'
      throw new Error(t(`agent.ui.${key}`), { cause: error })
    }
    throw error
  }
}
const emit = defineEmits<{ (e: 'continue'): void }>()
</script>

<template>
  <template v-if="item.kind === 'ui'">
    <p v-if="item.deleted" class="q-ma-sm text-caption">{{
      t('agent.ui.closed')
    }}</p>
    <AgentUiSurface
      v-else
      :item="item"
      :actions-enabled="actionsEnabled"
      :actions-disabled-hint="actionsDisabledHint"
      :on-action="sendAction"
    />
  </template>
  <AgentBusMessage
    v-else-if="item.kind === 'bus'"
    :message="item.message"
    :chat-id="chatId"
    :time="time"
  />
  <p
    v-else-if="item.kind === 'bus-turn'"
    class="q-ma-sm text-caption row no-wrap items-baseline"
  >
    <span class="col">{{
      t('agent.bus.turn', { senders: item.senders.join(', ') })
    }}</span>
    <span class="agent-item-time q-ml-sm">{{ time }}</span>
  </p>
  <AgentUserMessage
    v-else-if="item.kind === 'user'"
    :item="item"
    :chat-id="chatId"
    :time="time"
  />
  <AgentAssistantMessage
    v-else-if="item.kind === 'agent'"
    :text="item.text"
    :time="time"
    :source="{ type: 'message', sessionId: chatId, messageId: item.id }"
  />
  <AgentThoughtMessage
    v-else-if="item.kind === 'thought'"
    :text="item.text"
    :time="time"
  />
  <AgentAutoApprovedMessage
    v-else-if="item.kind === 'auto-approved'"
    :title="item.title"
    :time="time"
  />

  <AgentToolCard
    v-else-if="item.kind === 'tool'"
    class="agent-item"
    :item="item"
    :time="time"
  />

  <AgentErrorMessage
    v-else
    :text="item.text"
    :time="time"
    :can-continue="canContinue"
    @continue="emit('continue')"
  />
</template>

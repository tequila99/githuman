<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { QScrollArea } from 'quasar'
import type { AgentChainStopRequest } from '@/api/types'
import { useChatScroll } from '@/composables/use-chat-scroll'
import { useChatSystemRequests } from '@/composables/use-chat-system-requests'
import { useNotifyError } from '@/composables/use-notify-error'
import { useAgentStore } from '@/stores/agent-store'
import type { ChatState } from '@/utils/agent-chat'
import AgentChatItem from './AgentChatItem.vue'
import AgentChainStopCard from './AgentChainStopCard.vue'
import AgentPermissionCard from './AgentPermissionCard.vue'
import AgentSystemRequest from './AgentSystemRequest.vue'

const props = defineProps<{
  chatId: string
  chat: ChatState
  active: boolean
  locked: boolean
}>()
const emit = defineEmits<{ answerChainStop: [answer: AgentChainStopRequest] }>()
const { t } = useI18n()
const notifyError = useNotifyError()
const store = useAgentStore()

const systemRequests = useChatSystemRequests(() => props.chatId)
const requestCount = computed(
  () => props.chat.permissions.length + systemRequests.value.length
)
const showSpinner = computed(
  () => props.chat.status === 'busy' && requestCount.value === 0
)
const chainStops = computed(() =>
  props.chat.status !== 'closed' && !props.locked ? props.chat.busStops : []
)
const lastItem = computed(() => props.chat.items.at(-1))
const canContinue = computed(
  () =>
    !props.locked &&
    lastItem.value?.kind === 'error' &&
    props.chat.status === 'ready'
)

const scroll = useTemplateRef<QScrollArea>('scroll')
const { onScroll, followOutput } = useChatScroll({
  active: () => props.active,
  items: () => props.chat.items,
  requestCount,
  scrollTo: top => scroll.value?.setScrollPosition('vertical', top)
})

async function resume() {
  try {
    await store.send('Continue', [], props.chatId)
  } catch (err) {
    notifyError(t('agent.sendFailed'), err)
  }
}
</script>

<template>
  <q-scroll-area ref="scroll" class="col agent-view__scroll" @scroll="onScroll">
    <div class="agent-view__feed">
      <q-resize-observer :debounce="0" @resize="followOutput" />
      <AgentChatItem
        v-for="item in chat.items"
        :key="`${chat.uiEpoch}:${item.id}`"
        :item="item"
        :chat-id="chatId"
        :can-continue="canContinue && item === lastItem"
        @continue="resume"
      />
      <AgentChainStopCard
        v-for="stop in chainStops"
        :key="stop.chainId"
        :reason="stop.reason"
        @answer="
          emit('answerChainStop', { chainId: stop.chainId, resume: $event })
        "
      />
      <AgentPermissionCard
        v-for="permission in chat.permissions"
        :key="permission.requestId"
        :permission="permission"
        @answer="
          optionId =>
            store.answerPermission(permission.requestId, optionId, chatId)
        "
      />
      <AgentSystemRequest
        v-for="request in systemRequests"
        :key="request.id"
        :request="request"
      />
      <div v-if="showSpinner" class="row justify-center">
        <q-spinner-dots color="primary" size="24px" />
      </div>
    </div>
  </q-scroll-area>
</template>

<style scoped>
/* Keep wide code blocks and tables inside the panel. */
.agent-view__scroll :deep(.q-scrollarea__content) {
  width: 100%;
}
.agent-view__feed {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
}
</style>

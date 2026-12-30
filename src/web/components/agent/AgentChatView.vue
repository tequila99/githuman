<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentChainStopRequest } from '@/api/types'
import { useNoteChatDrop } from '@/composables/notes/use-note-chat-drop'
import { useNotifyError } from '@/composables/use-notify-error'
import { useAgentStore } from '@/stores/agent-store'
import AgentChatBanners from './AgentChatBanners.vue'
import AgentChatFeed from './AgentChatFeed.vue'
import AgentComposer from './AgentComposer.vue'
import AgentUsageButton from './AgentUsageButton.vue'
import AgentSessionTasks from './AgentSessionTasks.vue'

const props = defineProps<{
  chatId: string
  /** Hidden chats stay mounted to keep their drafts and scroll positions. */
  active: boolean
  autofocus?: boolean
}>()

const { t } = useI18n()
const notifyError = useNotifyError()
const store = useAgentStore()

const entry = computed(() => store.chats[props.chatId])
const locked = computed(
  () =>
    Boolean(entry.value?.info.blockedBySessionId) ||
    Boolean(entry.value?.info.reserved)
)
const successor = computed(() => {
  const id = entry.value?.info.blockedBySessionId
  return id ? (store.chats[id]?.info.name ?? id) : ''
})
const chat = computed(() => entry.value?.chat)
const noteDrop = useNoteChatDrop(() =>
  props.active && !locked.value && chat.value?.status !== 'closed'
    ? props.chatId
    : null
)
const preset = computed(() =>
  store.presets.find(p => p.id === entry.value?.info.presetId)
)

const composer = useTemplateRef<InstanceType<typeof AgentComposer>>('composer')
watch(
  () => props.active,
  async active => {
    if (!active) return
    await nextTick()
    if (props.active && props.autofocus !== false) composer.value?.focus()
  }
)

async function changeInbox(stop?: AgentChainStopRequest) {
  try {
    if (stop) {
      await store.answerChainStop(props.chatId, stop.chainId, stop.resume)
    } else {
      await store.deliverInbox(props.chatId)
    }
  } catch (error) {
    notifyError(t('agent.bus.updateFailed'), error)
  }
}
</script>

<template>
  <div
    v-if="entry && chat"
    class="agent-view column no-wrap"
    :class="{ 'note-drop-active': noteDrop.hovered.value }"
    @dragover="noteDrop.over"
    @dragleave="noteDrop.leave"
    @drop="noteDrop.drop"
  >
    <div v-if="chat.busPending" class="q-px-sm q-py-xs text-caption">
      {{ t('agent.bus.inbox') }}
      <q-badge color="primary">{{ chat.busPending }}</q-badge>
    </div>
    <AgentChatBanners
      :auto-approves-edits="preset?.autoApprovesEdits ?? false"
      :auto-approve="chat.autoApprove"
      :review-stale="entry.reviewStale"
      :closed="chat.status === 'closed'"
      :error="entry.error"
      :bus-paused="chat.busPaused && !locked && chat.status !== 'closed'"
      @deliver-inbox="changeInbox()"
      @disable-auto-approve="store.setAutoApprove(false, chatId)"
    />

    <q-banner v-if="locked" dense class="text-info">
      {{
        entry.info.blockedBySessionId
          ? t('handoff.readOnly', { chat: successor })
          : t('handoff.preparing')
      }}
      <q-btn
        v-if="entry.info.blockedBySessionId"
        flat
        dense
        no-caps
        :label="t('handoff.openTarget')"
        @click="store.openChat(entry.info.blockedBySessionId!)"
      />
      <AgentUsageButton
        :preset-id="entry.info.presetId"
        :usage="chat.usage"
        :turn-usage="chat.turnUsage"
      />
    </q-banner>
    <q-banner v-if="entry.info.hasInitialContext" dense>{{
      t('handoff.initialContext')
    }}</q-banner>
    <AgentSessionTasks :chat-id="chatId" :active="active" />

    <AgentChatFeed
      :chat-id="chatId"
      :chat="chat"
      :active="active"
      :locked="locked"
      @answer-chain-stop="changeInbox"
    />

    <AgentComposer
      v-show="!locked"
      ref="composer"
      :chat-id="chatId"
      :active="active && !locked"
    />
  </div>
</template>

<style scoped>
.agent-view {
  position: absolute;
  inset: 0;
}
</style>

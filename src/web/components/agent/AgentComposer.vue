<script setup lang="ts">
import {
  computed,
  nextTick,
  onScopeDispose,
  shallowRef,
  useTemplateRef,
  watch
} from 'vue'
import { useEventListener } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import AgentMentionEditor from './AgentMentionEditor.vue'
import AgentComposerContext from './AgentComposerContext.vue'
import AgentComposerAddMenu from './AgentComposerAddMenu.vue'
import AgentComposerSubmitButton from './AgentComposerSubmitButton.vue'
import AgentComposerSettings from './AgentComposerSettings.vue'
import AgentVoiceButton from './AgentVoiceButton.vue'
import AgentHandoffButton from './AgentHandoffButton.vue'
import { useNotifyError } from '@/composables/use-notify-error'
import { useAgentComposerConfig } from '@/composables/use-agent-composer-config'
import { useAgentAttachments } from '@/composables/use-agent-attachments'
import { useAgentAutoApprove } from '@/composables/use-agent-auto-approve'
import { mentionContext } from '@/utils/mention-editor'
import { isVoiceShortcut, isVoiceShortcutRelease } from '@/utils/speech'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'

const props = defineProps<{
  chatId: string
  /** The visible chat: a hidden one stops voice input. */
  active: boolean
}>()

const { t } = useI18n()
const store = useAgentStore()
const { narrow } = useWorkspaceNavigation()

const entry = computed(() => store.chats[props.chatId])
const status = computed(() => entry.value?.chat.status ?? 'closed')
const canHandoff = computed(
  () =>
    (status.value === 'ready' || status.value === 'closed') &&
    !entry.value?.info.reserved &&
    !entry.value?.info.blockedBySessionId
)
const pending = computed(() => entry.value?.pendingContext ?? [])
// The selected chat takes the voice shortcut. On desktop the shortcut opens a closed panel.
// A hidden narrow pane ignores it: a keyboard shortcut does not change the history (ADR 0082).
const shortcutTarget = computed(
  () => props.active || (!narrow.value && store.activeId === props.chatId)
)

const editor = useTemplateRef<InstanceType<typeof AgentMentionEditor>>('editor')
const voice = useTemplateRef<InstanceType<typeof AgentVoiceButton>>('voice')
const isEmpty = shallowRef(true)
const voiceShortcutHeld = shallowRef(false)

function releaseVoiceShortcut() {
  if (!voiceShortcutHeld.value) return
  voiceShortcutHeld.value = false
  voice.value?.release()
}

useEventListener(
  () => window,
  'keyup',
  (event: KeyboardEvent) => {
    if (!isVoiceShortcutRelease(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    releaseVoiceShortcut()
  },
  () => ({ capture: true, disabled: !voiceShortcutHeld.value })
)
useEventListener(
  () => window,
  'blur',
  releaseVoiceShortcut,
  () => ({ disabled: !voiceShortcutHeld.value })
)
useEventListener(
  () => document,
  'visibilitychange',
  () => {
    if (document.visibilityState === 'hidden') releaseVoiceShortcut()
  },
  () => ({ disabled: !voiceShortcutHeld.value })
)
watch(
  () => [props.active, status.value] as const,
  ([active, state]) => {
    if (!active || state === 'closed') releaseVoiceShortcut()
  },
  { flush: 'sync' }
)
onScopeDispose(releaseVoiceShortcut)

// Quasar's Space alias matches the character only; modified keys can have a different key value.
useEventListener(
  () => window,
  'keydown',
  async (event: KeyboardEvent) => {
    if (voiceShortcutHeld.value && event.code === 'Space') {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    if (!isVoiceShortcut(event)) return
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
    if (!voice.value) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!props.active) store.panelOpen = true
    voiceShortcutHeld.value = true
    await nextTick()
    if (
      !voiceShortcutHeld.value ||
      !props.active ||
      status.value === 'closed'
    ) {
      return
    }
    if (!voice.value?.press()) {
      voiceShortcutHeld.value = false
      return
    }
    editor.value?.focus()
  },
  () => ({
    capture: true,
    disabled: !shortcutTarget.value || status.value === 'closed'
  })
)

const notifyError = useNotifyError()
const {
  modelOption,
  levelOption,
  modeOption,
  menuOptions,
  settingsLocked,
  changeConfig,
  cycleMode
} = useAgentComposerConfig(() => props.chatId)
const { attachFiles } = useAgentAttachments(() => props.chatId)
const { toggleAutoApprove } = useAgentAutoApprove(() => props.chatId)

async function send() {
  const targetEditor = editor.value
  const targetId = props.chatId
  const message = targetEditor?.serialize()
  if (!message || message.text === '') return
  try {
    const sent = await store.send(
      message.text,
      mentionContext(message.paths),
      targetId
    )
    if (sent && props.chatId === targetId && editor.value === targetEditor) {
      targetEditor?.clear()
    }
  } catch (err) {
    notifyError(t('agent.sendFailed'), err)
  }
}

defineExpose({ focus: () => editor.value?.focus() })
</script>

<template>
  <div v-if="entry" class="agent-composer">
    <div class="agent-composer__box">
      <AgentComposerContext
        :items="pending"
        @remove="index => store.removeContext(index, chatId)"
      />
      <!-- Buttons stay on the bottom edge however tall the text grows. -->
      <div class="row no-wrap items-end">
        <AgentComposerAddMenu
          :disabled="status === 'closed'"
          @files="attachFiles"
          @mention="editor?.startMention()"
        />
        <AgentMentionEditor
          ref="editor"
          class="col"
          :disabled="status === 'closed'"
          :placeholder="t('agent.placeholder')"
          :label="t('agent.title')"
          :cycle-mode="modeOption !== undefined"
          :commands="entry?.chat.commands"
          @submit="send"
          @cycle-mode="cycleMode"
          @empty-change="empty => (isEmpty = empty)"
          @files="attachFiles"
        />

        <AgentVoiceButton
          ref="voice"
          :disabled="status === 'closed'"
          :active="active"
          @press="editor?.saveCaret()"
          @commit="text => editor?.insertText(text, active)"
        />

        <AgentHandoffButton
          v-if="!entry.info.kind"
          :source-session-id="chatId"
          :disabled="!canHandoff"
        />
        <AgentComposerSubmitButton
          :status="status"
          :is-empty="isEmpty"
          @send="send"
          @cancel="store.cancel(chatId)"
        />
      </div>
      <div role="status">
        <div
          v-if="status === 'busy' && !isEmpty"
          class="agent-composer__hint text-caption q-px-sm q-pb-sm"
        >
          {{ t('agent.sendBusy') }}
        </div>
      </div>
    </div>

    <AgentComposerSettings
      :entry="entry"
      :model-option="modelOption"
      :level-option="levelOption"
      :mode-option="modeOption"
      :menu-options="menuOptions"
      :settings-locked="settingsLocked"
      @select="changeConfig"
      @toggle-auto-approve="toggleAutoApprove"
    />
  </div>
</template>

<style scoped>
.agent-composer {
  flex: 0 0 auto;
  padding: 4px 16px 10px;
}
.agent-composer__box {
  border: 1px solid rgba(128, 128, 128, 0.45);
  border-radius: 8px;
}
.agent-composer__box:focus-within {
  border-color: var(--q-primary);
}
.agent-composer__hint {
  opacity: 0.75;
}
</style>

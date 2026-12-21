<script setup lang="ts">
import { nextTick, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import type { AgentCommand } from '@/api/types'
import { AGENT_POPUP_WIDTH } from '@/constants/agent-popup'

const props = defineProps<{
  items: AgentCommand[]
  active: number
  /** Viewport position of the list's bottom-left corner. */
  left: number
  bottom: number
  /** The `id` of the list; option `n` has `${idPrefix}-${n}` for aria-activedescendant. */
  idPrefix: string
}>()
const emit = defineEmits<{ (e: 'pick', index: number): void }>()

const { t } = useI18n()
const $q = useQuasar()

watch(
  () => props.active,
  async index => {
    await nextTick()
    document
      .getElementById(`${props.idPrefix}-${index}`)
      ?.scrollIntoView({ block: 'nearest' })
  }
)
</script>

<template>
  <!-- In <body>: the chat panel clips anything that sticks out of it. -->
  <Teleport to="body">
    <div
      :id="idPrefix"
      class="agent-command-popup shadow-4"
      :class="$q.dark.isActive ? 'bg-grey-9 text-white' : 'bg-white text-dark'"
      role="listbox"
      :aria-label="t('agent.commands.list')"
      :style="{
        left: `${left}px`,
        bottom: `${bottom}px`,
        width: `${AGENT_POPUP_WIDTH}px`
      }"
      @mousedown.prevent
    >
      <div
        v-for="(command, i) in items"
        :id="`${idPrefix}-${i}`"
        :key="command.name"
        role="option"
        class="agent-command-popup__item"
        :class="{ 'agent-command-popup__item--active': i === active }"
        :aria-selected="i === active"
        @click="emit('pick', i)"
      >
        <span class="agent-command-popup__name">/{{ command.name }}</span>
        <span v-if="command.hint" class="agent-command-popup__hint">{{
          command.hint
        }}</span>
        <span class="agent-command-popup__description">{{
          command.description
        }}</span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.agent-command-popup {
  position: fixed;
  z-index: 6000;
  max-width: calc(100vw - 16px);
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid rgba(128, 128, 128, 0.35);
  border-radius: 6px;
  font-size: 13px;
}
.agent-command-popup__item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 10px;
  cursor: pointer;
}
.agent-command-popup__item--active {
  background: rgba(25, 118, 210, 0.18);
}
.agent-command-popup__name {
  flex: 0 0 auto;
  font-weight: 500;
}
.agent-command-popup__hint {
  flex: 0 0 auto;
  opacity: 0.6;
  font-size: 11.5px;
}
.agent-command-popup__description {
  min-width: 0;
  overflow: hidden;
  opacity: 0.6;
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

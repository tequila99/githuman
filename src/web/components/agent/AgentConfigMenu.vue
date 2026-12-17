<script setup lang="ts">
import { mdiChevronRight, mdiDotsVertical } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { AgentConfigOption } from '@/api/types'
import { selectValueName } from '@/utils/agent-config'
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'
import AgentConfigChoices from './AgentConfigChoices.vue'

defineProps<{
  options: AgentConfigOption[]
  /** The user cannot change the settings now, e.g. the agent is answering. */
  disabled: boolean
  /** The ID of the mode setting: its item tells the key that cycles it. */
  modeId?: string | undefined
}>()
const emit = defineEmits<{
  (e: 'select', option: AgentConfigOption, value: string | boolean): void
}>()
const { t } = useI18n()

function valueName(option: AgentConfigOption): string {
  if (option.type === 'boolean') {
    return t(
      option.currentValue === true ? 'agent.config.on' : 'agent.config.off'
    )
  }
  // A select without a value would repeat the setting name next to it.
  return option.currentValue === '' ? '' : selectValueName(option)
}
</script>

<template>
  <q-btn
    flat
    dense
    round
    size="sm"
    class="app-icon-control"
    :icon="mdiDotsVertical"
    :aria-label="t('agent.config.more')"
    aria-haspopup="menu"
  >
    <q-tooltip :delay="TOOLTIP_DELAY_MS">{{
      t('agent.config.more')
    }}</q-tooltip>
    <q-menu anchor="top right" self="bottom right">
      <q-list class="agent-menu agent-cfg-menu">
        <q-item
          v-for="option in options"
          :key="option.id"
          dense
          clickable
          :disable="disabled"
          aria-haspopup="menu"
        >
          <q-item-section>
            <q-item-label>{{ option.name }}</q-item-label>
            <q-item-label v-if="option.id === modeId" caption>{{
              t('agent.modeHint')
            }}</q-item-label>
          </q-item-section>
          <q-item-section side class="agent-cfg-menu__value">
            {{ valueName(option) }}
          </q-item-section>
          <q-item-section side>
            <q-icon :name="mdiChevronRight" size="16px" />
          </q-item-section>
          <!-- The choices open in a second menu next to the item. A disabled item does not stop the click, so the menu checks it. -->
          <q-menu anchor="top end" self="top start" :no-parent-event="disabled">
            <AgentConfigChoices
              :option="option"
              :disabled="disabled"
              :close-depth="2"
              @select="value => emit('select', option, value)"
            />
          </q-menu>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<style scoped>
.agent-cfg-menu {
  min-width: 240px;
  max-width: calc(100vw - 24px);
}
.agent-cfg-menu .agent-cfg-menu__value {
  /* The shared menu style gives side sections the width of an icon; the value needs its own width. */
  flex-shrink: 0;
  width: auto;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.7;
}
</style>

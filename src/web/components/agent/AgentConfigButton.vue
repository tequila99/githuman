<script setup lang="ts">
import {
  mdiCheckboxBlankOutline,
  mdiCheckboxMarked,
  mdiChevronDown
} from '@mdi/js'
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'
import { computed } from 'vue'
import type { AgentConfigOption } from '@/api/types'
import { selectValueName } from '@/utils/agent-config'
import AgentConfigChoices from './AgentConfigChoices.vue'

const props = defineProps<{
  option: AgentConfigOption
  /** The user cannot change this setting now, e.g. the agent is answering. */
  disabled: boolean
  /** Shown in the tooltip, e.g. the key that cycles this setting. */
  hint?: string
}>()
const emit = defineEmits<{ (e: 'select', value: string | boolean): void }>()

const current = computed(() => selectValueName(props.option))
</script>

<template>
  <q-btn
    v-if="option.type === 'boolean'"
    flat
    dense
    no-caps
    size="sm"
    class="app-icon-control agent-cfg"
    :disable="disabled"
    :icon="
      option.currentValue === true ? mdiCheckboxMarked : mdiCheckboxBlankOutline
    "
    :label="option.name"
    :aria-pressed="option.currentValue === true"
    @click="emit('select', option.currentValue !== true)"
  >
    <q-tooltip :delay="TOOLTIP_DELAY_MS">
      {{ option.name }}<template v-if="hint"> · {{ hint }}</template>
    </q-tooltip>
  </q-btn>
  <q-btn
    v-else
    flat
    dense
    no-caps
    size="sm"
    :icon-right="mdiChevronDown"
    class="app-icon-control agent-cfg"
    :disable="disabled"
    :label="current"
    :aria-label="
      current === option.name ? current : `${option.name}: ${current}`
    "
    aria-haspopup="listbox"
  >
    <q-tooltip :delay="TOOLTIP_DELAY_MS">
      {{ option.name }}<template v-if="hint"> · {{ hint }}</template>
    </q-tooltip>
    <q-menu anchor="top left" self="bottom left">
      <AgentConfigChoices
        :option="option"
        @select="value => emit('select', value)"
      />
    </q-menu>
  </q-btn>
</template>

<style scoped>
.agent-cfg {
  max-width: 190px;
  font-size: 12px;
}
.agent-cfg :deep(.q-btn__content) {
  flex-wrap: nowrap;
}
.agent-cfg :deep(.block) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

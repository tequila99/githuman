<script setup lang="ts">
import { mdiChevronRight, mdiDotsVertical } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { AgentConfigOption } from '@/api/types'
import { selectValueName } from '@/utils/agent-config'
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'
import AgentConfigChoices from './AgentConfigChoices.vue'

const props = defineProps<{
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
  // A select without a value would repeat the setting name next to it.
  return option.currentValue === '' ? '' : selectValueName(option)
}

function activate(option: AgentConfigOption) {
  if (props.disabled || option.type !== 'boolean') return
  emit('select', option, option.currentValue !== true)
}

function toggle(option: AgentConfigOption, value: boolean) {
  if (props.disabled) return
  emit('select', option, value)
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
          :role="option.type === 'boolean' ? 'menuitemcheckbox' : 'menuitem'"
          :aria-checked="
            option.type === 'boolean' ? option.currentValue === true : undefined
          "
          :aria-haspopup="option.type === 'boolean' ? undefined : 'menu'"
          @click="activate(option)"
        >
          <q-item-section>
            <q-item-label>{{ option.name }}</q-item-label>
            <q-item-label v-if="option.id === modeId" caption>{{
              t('agent.modeHint')
            }}</q-item-label>
          </q-item-section>
          <q-item-section
            v-if="option.type === 'boolean'"
            side
            class="agent-cfg-menu__toggle"
          >
            <q-toggle
              :model-value="option.currentValue === true"
              dense
              :disable="disabled"
              tabindex="-1"
              aria-hidden="true"
              @click.stop
              @update:model-value="value => toggle(option, value)"
            />
          </q-item-section>
          <template v-else>
            <q-item-section side class="agent-cfg-menu__value">
              {{ valueName(option) }}
            </q-item-section>
            <q-item-section side>
              <q-icon :name="mdiChevronRight" size="16px" />
            </q-item-section>
            <!-- The choices open in a second menu next to the item. A disabled item does not stop the click, so the menu checks it. -->
            <q-menu
              anchor="top end"
              self="top start"
              :no-parent-event="disabled"
            >
              <AgentConfigChoices
                :option="option"
                :disabled="disabled"
                :close-depth="2"
                @select="value => emit('select', option, value)"
              />
            </q-menu>
          </template>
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
.agent-cfg-menu .agent-cfg-menu__toggle {
  /* The switch needs more room than the icon-sized side column gives it. */
  width: auto;
  padding-left: 8px;
}
</style>

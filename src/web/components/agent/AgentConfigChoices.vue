<script setup lang="ts">
import { mdiCheck } from '@mdi/js'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentConfigChoice, AgentConfigOption } from '@/api/types'
import {
  isSubscriptionModel,
  subscriptionModelChoices
} from '@/utils/agent-model-filter'

/** Above this many choices the list gets a filter box (pi offers hundreds of models). */
const FILTER_THRESHOLD = 8

const props = withDefaults(
  defineProps<{
    option: AgentConfigOption
    /** The settings became locked while the list is open, e.g. the agent started to answer. */
    disabled?: boolean
    /** How many open menus a choice closes: 2 also closes the menu that opened this list. */
    closeDepth?: number
  }>(),
  { disabled: false, closeDepth: 1 }
)
const emit = defineEmits<{ (e: 'select', value: string | boolean): void }>()

const { t } = useI18n()
// A menu mounts its content when it opens, so these values reset for each opening.
const filter = ref('')
const subscriptionOnly = ref(true)

// A boolean setting gets two choices, so that every setting opens the same kind of list.
const choices = computed<AgentConfigChoice[]>(() =>
  props.option.type === 'boolean'
    ? [
        { value: 'true', name: t('agent.config.on') },
        { value: 'false', name: t('agent.config.off') }
      ]
    : (props.option.options ?? [])
)
const currentValue = computed(() => String(props.option.currentValue))
const hasSubscriptionModels = computed(() =>
  choices.value.some(isSubscriptionModel)
)
const availableChoices = computed(() =>
  hasSubscriptionModels.value && subscriptionOnly.value
    ? subscriptionModelChoices(choices.value)
    : choices.value
)
const shown = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  return needle === ''
    ? availableChoices.value
    : availableChoices.value.filter(
        c =>
          c.name.toLowerCase().includes(needle) ||
          c.value.toLowerCase().includes(needle)
      )
})

function choose(value: string) {
  emit('select', props.option.type === 'boolean' ? value === 'true' : value)
}
</script>

<template>
  <div v-if="hasSubscriptionModels" class="q-pa-xs">
    <q-toggle
      v-model="subscriptionOnly"
      dense
      :label="t('agent.config.subscriptionOnly')"
    />
  </div>
  <div v-if="availableChoices.length > FILTER_THRESHOLD" class="q-pa-xs">
    <q-input
      v-model="filter"
      dense
      outlined
      autofocus
      :placeholder="t('agent.config.filter')"
    />
  </div>
  <q-virtual-scroll
    v-if="shown.length > 0"
    v-slot="{ item }"
    :items="shown"
    :virtual-scroll-item-size="40"
    class="agent-menu agent-cfg__list"
    :class="{
      'agent-cfg__list--wide': availableChoices.length > FILTER_THRESHOLD
    }"
  >
    <q-item
      :key="item.value"
      v-close-popup="closeDepth"
      dense
      clickable
      :disable="disabled"
      @click="choose(item.value)"
    >
      <!-- The current choice carries a check; the column stays so names line up. -->
      <q-item-section avatar>
        <q-icon
          v-if="item.value === currentValue"
          :name="mdiCheck"
          size="16px"
          color="primary"
        />
      </q-item-section>
      <q-item-section>
        <q-item-label>{{ item.name }}</q-item-label>
        <q-item-label v-if="item.description || item.group" caption>
          {{ item.group }}{{ item.group && item.description ? ' · ' : ''
          }}{{ item.description }}
        </q-item-label>
      </q-item-section>
    </q-item>
  </q-virtual-scroll>
  <q-item v-else dense>
    <q-item-section class="text-grey">
      {{ t('agent.config.noMatch') }}
    </q-item-section>
  </q-item>
</template>

<style scoped>
.agent-cfg__list {
  max-width: calc(100vw - 24px);
  overflow-x: hidden;
  /* No fixed minimum: on a phone the submenu gets only the space beside the first menu. */
  min-width: 0;
  max-height: 300px;
}
/* A long list keeps one width while the filter changes it. */
.agent-cfg__list--wide {
  width: 340px;
}
</style>

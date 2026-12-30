<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentUsage, JournalUsage as TurnUsage } from '@/api/types'
import JournalUsage from '@/components/journal/JournalUsage.vue'
import { useAgentLimitsStore } from '@/stores/agent-limits-store'
import AgentLimitsAgent from './AgentLimitsAgent.vue'
import { limitColor } from '@/utils/agent-limits'
import { contextPercent, formatCount } from '@/utils/journal-usage'
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'

const props = defineProps<{
  presetId: string
  usage: AgentUsage | null
  turnUsage: TurnUsage | null
}>()

const { t } = useI18n()
const limitsStore = useAgentLimitsStore()
const limits = computed(() =>
  limitsStore.agents.find(agent => agent.presetId === props.presetId)
)
const percent = computed(() =>
  props.usage ? contextPercent(props.usage) : null
)
const load = computed(() =>
  props.usage && percent.value !== null
    ? t('journal.usage.contextValue', {
        used: formatCount(props.usage.used),
        size: formatCount(props.usage.size),
        percent: percent.value
      })
    : t('journal.usage.unknown')
)
</script>

<template>
  <q-btn
    v-if="usage || turnUsage"
    flat
    dense
    no-caps
    size="sm"
    class="app-icon-control"
    aria-haspopup="dialog"
    :aria-label="`${t('agent.usage.button')}: ${load}`"
  >
    <span v-if="percent === null" class="text-body2">—</span>
    <template v-else>
      <q-circular-progress
        size="16px"
        :thickness="0.3"
        :value="Math.min(percent, 100)"
        :color="limitColor(percent)"
        track-color="grey-5"
      />
      <span class="agent-usage__percent q-ml-xs">{{ percent }}%</span>
    </template>
    <q-tooltip :delay="TOOLTIP_DELAY_MS"
      >{{ t('agent.usage.button') }}: {{ load }}</q-tooltip
    >
    <q-menu
      anchor="top right"
      self="bottom right"
      max-width="360px"
      role="dialog"
      :aria-label="t('agent.usage.button')"
    >
      <div class="agent-usage__menu q-pa-sm text-caption">
        <strong>{{ t('agent.usage.now') }}</strong>
        <div>{{ load }}</div>
        <JournalUsage
          hide-context
          :title="t('agent.usage.lastTurn')"
          :usage="turnUsage ?? undefined"
        />
        <div v-if="limits" class="q-mt-md">
          <strong>{{ t('agentLimits.title') }}</strong>
          <AgentLimitsAgent :agent="limits" />
        </div>
      </div>
    </q-menu>
  </q-btn>
</template>

<style scoped>
/* The popup holds many numbers, so its text is one step below the caption size. */
.agent-usage__menu {
  font-size: 11px;
  line-height: 18px;
}
.agent-usage__menu :deep(.agent-limits-agent__note) {
  font-size: 10px;
}

/* The wide panel shares this row with the model settings, so only the ring fits. */
.agent-usage__percent {
  display: none;
}
.workspace--narrow .agent-usage__percent {
  display: inline;
}
</style>

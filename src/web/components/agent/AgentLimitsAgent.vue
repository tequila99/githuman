<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { AgentLimits, AgentLimitWindow } from '@/api/types'
import { limitColor, limitWindowName } from '@/utils/agent-limits'
import { formatDateTime } from '@/utils/date'

// Keep fractional values below 100 until the agent reports a full window.
const PERCENT_FORMATTER = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 20
})

defineProps<{ agent: AgentLimits }>()
const { t } = useI18n()

function windowTitle(window: AgentLimitWindow, index: number): string {
  const { key, count, label } = limitWindowName(window)
  if (!key && !label) return t('agentLimits.window', { number: index + 1 })
  return [key && t(`agentLimits.${key}`, { count }), label]
    .filter(Boolean)
    .join(' · ')
}

function resetText(window: AgentLimitWindow): string {
  const time = window.resetsAt
    ? formatDateTime(window.resetsAt)
    : window.resetsText
  return time
    ? t('agentLimits.resets', { time })
    : t('agentLimits.resetUnknown')
}
</script>

<template>
  <div class="agent-limits-agent">
    <div class="row items-center q-gutter-x-sm">
      <strong>{{ agent.title }}</strong>
      <q-badge v-if="agent.reached" color="negative">{{
        t('agentLimits.reached')
      }}</q-badge>
    </div>
    <div v-if="agent.state !== 'available'" class="agent-limits-agent__note">{{
      t(`agentLimits.${agent.state}`)
    }}</div>
    <div
      v-for="(window, index) in agent.windows"
      :key="window.id"
      class="q-mt-sm"
    >
      <div class="row justify-between q-gutter-x-md">
        <span>{{ windowTitle(window, index) }}</span>
        <span>{{
          t('agentLimits.used', {
            percent: PERCENT_FORMATTER.format(window.usedPercent)
          })
        }}</span>
      </div>
      <q-linear-progress
        rounded
        size="6px"
        class="q-my-xs"
        :value="Math.min(window.usedPercent / 100, 1)"
        :color="limitColor(window.usedPercent)"
        :aria-label="windowTitle(window, index)"
      />
      <div class="agent-limits-agent__note">{{ resetText(window) }}</div>
    </div>
    <div v-if="agent.checkedAt" class="agent-limits-agent__note q-mt-sm">{{
      t('agentLimits.checked', { time: formatDateTime(agent.checkedAt) })
    }}</div>
  </div>
</template>

<style scoped>
.agent-limits-agent__note {
  font-size: 12px;
  opacity: 0.75;
}
</style>

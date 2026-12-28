<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { JournalUsage } from '@/api/types'
import {
  contextPercent,
  formatCost,
  formatCount,
  tokenRows
} from '@/utils/journal-usage'

const props = defineProps<{
  usage?: JournalUsage | undefined
  title?: string | undefined
  /** The caller already shows the current context load. */
  hideContext?: boolean
}>()
const { t } = useI18n()
const groups = computed(() => {
  const { tokens, byModel = [] } = props.usage ?? {}
  return [
    ...(tokens ? [{ title: '', rows: tokenRows(tokens) }] : []),
    ...byModel.map(({ model, tokens: counts }) => ({
      title: t('journal.usage.model', { model }),
      rows: tokenRows(counts)
    }))
  ]
})
const contextLoad = computed(() => {
  const context = props.usage?.context
  return context
    ? t('journal.usage.contextValue', {
        used: formatCount(context.used),
        size: formatCount(context.size),
        percent: contextPercent(context) ?? 0
      })
    : ''
})
</script>
<template>
  <section class="journal-usage q-mt-md">
    <strong>{{ title ?? t('journal.usage.title') }}</strong>
    <div v-if="!usage" class="text-grey">{{ t('journal.usage.missing') }}</div>
    <template v-else>
      <div v-if="!usage.tokens">
        {{ t('journal.usage.total') }}: {{ t('journal.usage.unknown') }}
      </div>
      <div
        v-for="(group, index) in groups"
        :key="index"
        class="journal-usage__row"
      >
        <span v-if="group.title">{{ group.title }}</span>
        <span v-for="row in group.rows" :key="row.key"
          >{{ t('journal.usage.' + row.key) }}: {{ row.value }}</span
        >
      </div>
      <div v-if="!usage.byModel?.length">
        {{ t('journal.usage.byModel') }}: {{ t('journal.usage.unknown') }}
      </div>
      <div v-if="usage.cost" class="journal-usage__row">
        <span
          >{{ t('journal.usage.cost') }}:
          {{ formatCost(usage.cost.amount, usage.cost.currency) }}</span
        >
        <span
          >{{ t('journal.usage.sessionCost') }}:
          {{ formatCost(usage.cost.sessionTotal, usage.cost.currency) }}</span
        >
      </div>
      <div v-else>
        {{ t('journal.usage.cost') }}: {{ t('journal.usage.unknown') }}
      </div>
      <div v-if="!hideContext">
        {{ t('journal.usage.context') }}:
        {{ contextLoad || t('journal.usage.unknown') }}
      </div>
    </template>
  </section>
</template>
<style scoped>
.journal-usage {
  overflow-wrap: anywhere;
}
.journal-usage__row {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
}
</style>

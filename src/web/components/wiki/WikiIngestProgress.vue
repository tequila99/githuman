<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { WikiOperation } from '@/api/types'

defineProps<{
  operation: WikiOperation
  transcript: readonly { kind: string; text: string }[]
}>()
const { t } = useI18n()
</script>
<template>
  <div class="text-caption">{{ t('wiki.ingest.progress') }}</div>
  <q-list dense bordered separator>
    <q-item v-for="target in operation.targets" :key="target.wikiId">
      <q-item-section>
        <q-item-label>{{ target.wikiName }}</q-item-label>
        <q-item-label caption>
          {{ t(`wiki.ingest.targetStates.${target.state}`) }}
          <span v-if="target.error"> — {{ target.error }}</span>
        </q-item-label>
      </q-item-section>
    </q-item>
  </q-list>
  <div v-if="transcript.length" class="wiki-transcript text-caption">
    <div v-for="(entry, index) in transcript" :key="index">
      <span class="text-grey-6">{{ entry.kind }}</span>
      {{ entry.text }}
    </div>
  </div>
  <div v-if="operation.report">
    <div class="text-caption">{{ t('wiki.ingest.report') }}</div>
    <div class="wiki-report">{{ operation.report }}</div>
  </div>
  <div v-if="operation.error" class="text-negative">
    {{ operation.error }}
  </div>
</template>
<style scoped>
.wiki-transcript,
.wiki-report {
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
}
</style>

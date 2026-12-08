<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useTimeout } from 'quasar'
import { isTerminalOperationState } from '../../../shared/wiki/operation-state'
import { useI18n } from 'vue-i18n'
import type { WikiOperation } from '@/api/types'
import WikiTranscript from './WikiTranscript.vue'

const props = defineProps<{
  operation: WikiOperation
  transcript: readonly { kind: string; text: string }[]
}>()
const { t } = useI18n()
const now = ref(Date.now())
const { registerTimeout, removeTimeout } = useTimeout()
const expired = computed(
  () =>
    isTerminalOperationState(props.operation.state) &&
    props.operation.expiresAt !== null &&
    Date.parse(props.operation.expiresAt) <= now.value
)
watch(
  () => [props.operation.id, props.operation.state, props.operation.expiresAt],
  () => {
    removeTimeout()
    now.value = Date.now()
    const expiresAt = props.operation.expiresAt
    if (expiresAt && Date.parse(expiresAt) > now.value) {
      registerTimeout(
        () => {
          now.value = Date.now()
        },
        Date.parse(expiresAt) - now.value + 1
      )
    }
  },
  { immediate: true }
)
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
  <WikiTranscript :entries="transcript" />
  <div v-if="operation.report && !expired">
    <div class="text-caption">{{ t('wiki.ingest.report') }}</div>
    <div class="wiki-report">{{ operation.report }}</div>
  </div>
  <div
    v-else-if="isTerminalOperationState(operation.state)"
    class="text-caption"
  >
    {{ t(expired ? 'wiki.ingest.reportExpired' : 'wiki.ingest.noReport') }}
  </div>
  <div v-if="operation.error" class="text-negative">
    {{ operation.error }}
  </div>
</template>
<style scoped>
.wiki-report {
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
}
</style>

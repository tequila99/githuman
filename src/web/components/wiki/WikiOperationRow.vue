<script setup lang="ts">
import { computed } from 'vue'
import { mdiClose } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { WikiOperation } from '@/api/types'
import { needsDecision } from '../../../shared/wiki/operation-state'
import OperationStatusDot from '@/components/OperationStatusDot.vue'
import { useWikiOperationCancel } from '@/composables/wiki/use-wiki-operation-cancel'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'

const props = defineProps<{ operation: WikiOperation }>()
const { t } = useI18n()
const store = useWikiOperationsStore()
const cancel = useWikiOperationCancel()
const waiting = computed(() => needsDecision(props.operation))
// The caption names the work: the note, the wiki or the question.
const subject = computed(
  () =>
    props.operation.note?.path ??
    props.operation.question ??
    props.operation.targets[0]?.wikiName ??
    ''
)
const activity = computed(() => {
  const { kind, phase } = props.operation
  const step = kind === 'ingest' && phase === 'routing' ? 'routing' : kind
  return t(`wiki.activity.${step}`, { name: subject.value })
})
</script>

<template>
  <div class="wiki-operation-row text-caption text-grey-6">
    <button
      type="button"
      class="wiki-operation-row__details"
      :title="subject"
      @click.stop="store.openOperation(operation.id)"
    >
      <OperationStatusDot
        :state="waiting ? 'attention' : 'working'"
        :label="waiting ? t('wiki.ingest.needsDecision') : activity"
      />
      <span class="ellipsis">{{
        waiting ? `${activity} · ${t('wiki.ingest.needsDecision')}` : activity
      }}</span>
    </button>
    <q-btn
      flat
      round
      dense
      size="xs"
      class="app-icon-control"
      :icon="mdiClose"
      :aria-label="t('wiki.cancelNamed', { name: activity })"
      @click.stop="cancel(operation.id)"
    />
  </div>
</template>

<style scoped>
.wiki-operation-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-family: var(--font-agent);
}
.wiki-operation-row__details {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
</style>

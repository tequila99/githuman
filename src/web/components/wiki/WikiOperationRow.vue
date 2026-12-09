<script setup lang="ts">
import { computed } from 'vue'
import { mdiClose } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import type { WikiOperation } from '@/api/types'
import OperationStatusDot from '@/components/OperationStatusDot.vue'
import { useWikiOperationCancel } from '@/composables/wiki/use-wiki-operation-cancel'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { wikiOperationCaption } from '@/utils/wiki-operation-caption'

const props = defineProps<{ operation: WikiOperation }>()
const { t } = useI18n()
const store = useWikiOperationsStore()
const cancel = useWikiOperationCancel()
const text = computed(() => wikiOperationCaption(t, props.operation))
</script>

<template>
  <div class="wiki-operation-row text-caption text-grey-6">
    <q-btn
      flat
      dense
      no-caps
      no-wrap
      align="left"
      padding="none"
      class="wiki-operation-row__details"
      :title="text.subject"
      @click.stop="store.openOperation(operation.id)"
    >
      <OperationStatusDot
        :state="text.waiting ? 'attention' : 'working'"
        :label="text.waiting ? t('wiki.ingest.needsDecision') : text.activity"
      />
      <span class="wiki-operation-row__caption ellipsis">{{
        text.caption
      }}</span>
    </q-btn>
    <q-btn
      flat
      round
      dense
      size="xs"
      class="app-icon-control"
      :icon="mdiClose"
      :aria-label="t('wiki.cancelNamed', { name: text.activity })"
      @click.stop="cancel(operation.id)"
    />
  </div>
</template>

<style scoped>
.wiki-operation-row {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
}
.wiki-operation-row__details {
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  font: inherit;
}
.wiki-operation-row__details :deep(.q-btn__content) {
  gap: 4px;
  min-width: 0;
  justify-content: flex-start;
}
/* A long caption must end with an ellipsis before the menu buttons. */
.wiki-operation-row__caption {
  min-width: 0;
}
</style>

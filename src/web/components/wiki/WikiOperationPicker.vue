<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { wikiOperationCaption } from '@/utils/wiki-operation-caption'

const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
const store = useWikiOperationsStore()
const options = computed(() =>
  store.activeOperations.map(operation => ({
    value: operation.id,
    label: wikiOperationCaption(t, operation).caption
  }))
)

// The menu icon opens one operation at once, so a choice of fewer than two has no use.
watch(
  () => store.activeOperations.length,
  count => {
    if (count < 2) open.value = false
  }
)

function choose(id: string) {
  open.value = false
  void store.openOperation(id)
}
</script>
<template>
  <q-dialog v-model="open">
    <q-card class="wiki-operation-picker">
      <DialogHeader
        :title="t('wiki.chooseOperation')"
        :close-label="t('common.close')"
      />
      <q-card-section class="q-pt-none">
        <q-select
          :model-value="null"
          dense
          outlined
          emit-value
          map-options
          :options="options"
          :label="t('wiki.operation')"
          @update:model-value="choose"
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.wiki-operation-picker {
  width: 480px;
  max-width: 92vw;
}
</style>

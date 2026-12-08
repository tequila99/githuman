<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import type { QSelect } from 'quasar'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  options: { label: string; value: string }[]
  disable?: boolean
}>()
const targets = defineModel<string[]>({ required: true })
const { t } = useI18n()
const select = useTemplateRef<QSelect>('select')
const chosen = computed(() =>
  targets.value.map(id => ({
    value: id,
    label: props.options.find(option => option.value === id)?.label ?? id
  }))
)

function remove(id: string) {
  targets.value = targets.value.filter(item => item !== id)
}
</script>
<template>
  <div>
    <!-- A multiple select keeps the menu open. Selected wikis show as chips below, so the menu closes after each choice. -->
    <q-select
      ref="select"
      v-model="targets"
      multiple
      hide-selected
      dense
      outlined
      emit-value
      map-options
      :options="options"
      :disable="disable"
      :label="t('wiki.ingest.targets')"
      @update:model-value="select?.hidePopup()"
    />
    <div class="wiki-targets scroll q-mt-xs">
      <q-chip
        v-for="item in chosen"
        :key="item.value"
        removable
        dense
        :disable="disable"
        class="wiki-targets__chip"
        @remove="remove(item.value)"
      >
        <span class="ellipsis">{{ item.label }}</span>
      </q-chip>
    </div>
  </div>
</template>
<style scoped>
/* Three rows of tags fit without a scroll bar. */
.wiki-targets {
  max-height: 96px;
}
.wiki-targets__chip {
  max-width: 100%;
}
</style>

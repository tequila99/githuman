<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  WIKI_DESCRIPTION_MAX,
  WIKI_INSTRUCTIONS_MAX
} from '../../../shared/wiki/constants.ts'

const props = defineProps<{ open: boolean; busy: boolean }>()
const description = defineModel<string>('description', { required: true })
const instructions = defineModel<string>('instructions', { required: true })
const { t } = useI18n()
const tab = shallowRef<'description' | 'instructions'>('description')
watch(
  () => props.open,
  () => {
    tab.value = 'description'
  }
)
</script>
<template>
  <q-tabs
    v-model="tab"
    dense
    no-caps
    align="left"
    class="q-mt-sm"
    active-color="primary"
  >
    <q-tab name="description" :label="t('wiki.description')" />
    <q-tab name="instructions" :label="t('wiki.instructions')" />
  </q-tabs>
  <q-separator />
  <q-tab-panels v-model="tab" class="col wiki-form__panels" animated>
    <q-tab-panel name="description" class="q-pa-none q-pt-sm">
      <q-input
        v-model="description"
        class="wiki-form__area"
        dense
        outlined
        type="textarea"
        :maxlength="WIKI_DESCRIPTION_MAX"
        :readonly="busy"
        :label="t('wiki.description')"
      />
    </q-tab-panel>
    <q-tab-panel name="instructions" class="q-pa-none q-pt-sm">
      <q-input
        v-model="instructions"
        class="wiki-form__area"
        dense
        outlined
        type="textarea"
        :maxlength="WIKI_INSTRUCTIONS_MAX"
        :readonly="busy"
        :label="t('wiki.instructions')"
      />
    </q-tab-panel>
  </q-tab-panels>
</template>
<style scoped>
/* The panel gives the text areas the rest of the dialog height. */
.wiki-form__panels {
  background: transparent;
  min-height: 0;
}
.wiki-form__panels :deep(.q-panel),
.wiki-form__panels :deep(.q-tab-panel) {
  height: 100%;
}
/* A text area keeps five lines of text without a scroll bar. */
.wiki-form__area {
  height: 100%;
  min-height: 9em;
}
.wiki-form__area :deep(.q-field__control),
.wiki-form__area :deep(.q-field__native) {
  height: 100%;
}
.wiki-form__area :deep(textarea) {
  resize: none;
}
</style>

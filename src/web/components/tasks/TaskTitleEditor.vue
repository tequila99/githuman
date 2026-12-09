<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { TASK_TITLE_MAX_LENGTH } from '../../../shared/tasks/constants.ts'

defineProps<{ title: string; readonly: boolean }>()
const emit = defineEmits<{ 'update:title': [title: string] }>()
const { t } = useI18n()
const editingTitle = shallowRef(false)
</script>

<template>
  <q-btn
    v-if="!editingTitle"
    flat
    dense
    no-caps
    align="left"
    padding="none"
    class="task-pane__title"
    :aria-label="t('tasks.titleField') + ': ' + title"
    :disable="readonly"
    @click="editingTitle = true"
  >
    <span class="text-h5 ellipsis-2-lines" :title="title">{{ title }}</span>
  </q-btn>
  <q-input
    v-else
    autofocus
    borderless
    dense
    :maxlength="TASK_TITLE_MAX_LENGTH"
    @blur="editingTitle = false"
    @keydown.enter.prevent="editingTitle = false"
    input-class="text-h5"
    :readonly="readonly"
    :model-value="title"
    :aria-label="t('tasks.titleField')"
    @update:model-value="value => emit('update:title', String(value ?? ''))"
  />
</template>

<style scoped>
.task-pane__title {
  width: 100%;
  min-height: 0;
  font: inherit;
  cursor: text;
}
.task-pane__title :deep(.q-btn__content) {
  display: block;
  width: 100%;
  text-align: left;
  overflow-wrap: anywhere;
}
/* A read-only title looks like plain text, so Quasar must not dim it. */
.task-pane__title.disabled {
  opacity: 1 !important;
  cursor: default !important;
}
.task-pane__title.disabled * {
  cursor: default !important;
}
</style>

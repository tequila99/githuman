<script setup lang="ts">
import CloseButton from '@/components/buttons/CloseButton.vue'
import { mdiCheck, mdiPlus } from '@mdi/js'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NotePropertyValue } from '../../../shared/notes/document.ts'
import { NOTE_PROPERTY_CREATE_TYPES } from '@/utils/notes/properties'
import { useNotePropertyCreate } from '@/composables/notes/use-note-property-create'
const props = defineProps<{
  add: (key: string, value: NotePropertyValue) => boolean
}>()
const { t } = useI18n()
const { adding, name, type, start, cancel, submit } = useNotePropertyCreate(
  (key, value) => props.add(key, value)
)
const types = computed(() =>
  NOTE_PROPERTY_CREATE_TYPES.map(value => ({
    label: t('notes.propertyTypes.' + value),
    value
  }))
)
</script>
<template>
  <form v-if="adding" class="note-property-add-form" @submit.prevent="submit">
    <q-input
      v-model="name"
      dense
      borderless
      autofocus
      :label="t('notes.propertyName')"
    />
    <q-select
      v-model="type"
      :options="types"
      emit-value
      map-options
      dense
      borderless
      :label="t('notes.propertyType')"
    />
    <q-btn
      class="app-icon-control"
      type="submit"
      flat
      dense
      :icon="mdiCheck"
      :aria-label="t('notes.addProperty')"
      :disable="!name.trim()"
    />
    <CloseButton :label="t('notes.done')" @click="cancel" :round="false" />
  </form>
  <q-btn v-else flat dense no-caps class="note-properties-add" @click="start"
    ><q-icon class="app-icon-neutral" :name="mdiPlus" size="20px" />{{
      t('notes.addProperty')
    }}</q-btn
  >
</template>
<style scoped>
.note-properties-add {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 0;
  font: inherit;
  color: #777;
  padding: 8px 0;
}
.note-properties-add:focus-visible {
  outline: 2px solid var(--q-primary);
  outline-offset: 2px;
}
.note-property-add-form {
  display: flex;
  gap: 12px;
  align-items: center;
}
.note-property-add-form :deep(.q-field) {
  flex: 1;
  min-width: 0;
}

.body--dark .note-properties-add {
  color: #aaa;
}
</style>

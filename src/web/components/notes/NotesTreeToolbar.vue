<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import SearchInput from '@/components/SearchInput.vue'
import { useAppTheme } from '@/composables/use-app-theme'
import type { NoteTagFilter } from '@/types/notes'
import type { NoteEntry } from '../../../shared/notes/types.ts'
import NoteFilters from './NoteFilters.vue'
import NewNoteButton from './NewNoteButton.vue'
import NewNoteFolderButton from './NewNoteFolderButton.vue'
defineProps<{ entries: NoteEntry[] }>()
const query = defineModel<string>('query', { required: true })
const filter = defineModel<NoteTagFilter>('filter', { required: true })
const emit = defineEmits<{ create: [folder: boolean] }>()
defineSlots<{ start(): unknown }>()
const { t } = useI18n()
const { isDark } = useAppTheme()
</script>
<template>
  <div class="q-pa-sm">
    <div class="notes-tree-toolbar row items-center q-mb-sm">
      <slot name="start" />
      <q-space />
      <NewNoteButton @click="emit('create', false)" />
      <NewNoteFolderButton @click="emit('create', true)" />
      <NoteFilters v-model="filter" :entries="entries" />
    </div>
    <SearchInput
      :dark="isDark"
      v-model="query"
      :placeholder="t('notes.search')"
      :aria-label="t('notes.search')"
      @clear="query = ''"
    />
  </div>
</template>
<style scoped>
.notes-tree-toolbar :deep(.q-btn) {
  color: #757575;
}
.body--dark .notes-tree-toolbar :deep(.q-btn) {
  color: #bdbdbd;
}
.notes-tree-toolbar :deep(.q-btn .q-icon) {
  font-size: 20px;
}
</style>

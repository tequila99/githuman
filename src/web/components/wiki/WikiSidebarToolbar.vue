<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import QuestionButton from '@/components/buttons/QuestionButton.vue'
import StructureCheckButton from '@/components/buttons/StructureCheckButton.vue'
import LintButton from '@/components/buttons/LintButton.vue'
import CheckReportButton from '@/components/buttons/CheckReportButton.vue'
import EditButton from '@/components/buttons/EditButton.vue'

// Edit, query and check act on a wiki, so they need a selected wiki folder.
defineProps<{
  folderSelected: boolean
  checking: boolean
  linting: boolean
}>()
const emit = defineEmits<{
  create: []
  edit: []
  check: []
  lint: []
  report: []
  query: []
}>()
const { t } = useI18n()
</script>
<template>
  <div class="wiki-toolbar row items-center no-wrap q-px-sm q-pt-sm q-mb-sm">
    <q-space />
    <AddButton
      :tooltip="t('wiki.new')"
      :disable="!folderSelected"
      @click="emit('create')"
    />
    <EditButton
      size="md"
      :tooltip="t('wiki.edit')"
      :aria-label="t('wiki.edit')"
      :disable="!folderSelected"
      @click="emit('edit')"
    />
    <QuestionButton
      :tooltip="t('wiki.query.title')"
      :disable="!folderSelected"
      @click="emit('query')"
    />
    <StructureCheckButton
      :tooltip="t('wiki.check')"
      :loading="checking"
      :disable="!folderSelected"
      @click="emit('check')"
    />
    <LintButton
      :tooltip="t('wiki.lint.start')"
      :loading="linting"
      :disable="!folderSelected"
      @click="emit('lint')"
    />
    <CheckReportButton
      :tooltip="t('wiki.lint.report')"
      :disable="!folderSelected"
      @click="emit('report')"
    />
  </div>
</template>
<style scoped>
/* The geometry repeats the notes toolbar. */
.wiki-toolbar :deep(.q-btn .q-icon) {
  font-size: 20px;
}
</style>

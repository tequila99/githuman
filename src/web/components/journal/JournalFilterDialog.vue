<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import FilterDialog from '@/components/FilterDialog.vue'
import ArtifactDefinitionPicker from '@/components/artifacts/ArtifactDefinitionPicker.vue'
import {
  defaultJournalFilters,
  journalFiltersActive,
  type JournalFilters
} from '@/utils/journal-navigation'
import { isCalendarDate } from '@/utils/date'

const open = defineModel<boolean>({ required: true })
const props = defineProps<{
  filters: JournalFilters
  storeId: string | null
  agentNames: string[]
  models: string[]
  optionsLoading?: boolean
  optionsError?: string | null
  hideTask?: boolean
}>()
const emit = defineEmits<{
  apply: [filters: JournalFilters]
  open: []
  close: []
}>()
const { t } = useI18n()
const pending = ref(defaultJournalFilters())
// The chosen value stays selectable while the lists load or after they fail.
function withCurrent(options: string[], current: string | null) {
  return current && !options.includes(current) ? [current, ...options] : options
}
const agentOptions = computed(() =>
  withCurrent(props.agentNames, pending.value.agentName)
)
const modelOptions = computed(() =>
  withCurrent(props.models, pending.value.model)
)
watch(open, shown => {
  if (shown) {
    emit('open')
  } else {
    emit('close')
  }
})
const rangeInvalid = computed(() =>
  Boolean(
    (pending.value.createdFrom && !isCalendarDate(pending.value.createdFrom)) ||
    (pending.value.createdTo && !isCalendarDate(pending.value.createdTo)) ||
    (pending.value.createdFrom &&
      pending.value.createdTo &&
      pending.value.createdFrom > pending.value.createdTo)
  )
)
const kinds = computed(() =>
  ['done', 'decision', 'open', 'next', 'note', 'system'].map(value => ({
    label: t('journal.kinds.' + value),
    value
  }))
)
const authors = computed(() =>
  ['user', 'agent', 'system'].map(value => ({
    label: t('journal.project.authors.' + value),
    value
  }))
)
function setTask(value: string | string[] | null) {
  pending.value = {
    ...pending.value,
    taskId: typeof value === 'string' ? value : null
  }
}
function apply() {
  if (rangeInvalid.value) return
  emit('apply', { ...pending.value })
  open.value = false
}
</script>
<template>
  <FilterDialog
    v-model="open"
    :can-reset="journalFiltersActive(pending)"
    @prepare="pending = { ...filters }"
    @reset="pending = defaultJournalFilters()"
    @apply="apply"
  >
    <ArtifactDefinitionPicker
      v-if="storeId && !hideTask"
      :key="storeId"
      :model-value="pending.taskId"
      :store-id="storeId"
      kind="task"
      @update:model-value="setTask"
    />
    <q-select
      v-model="pending.kind"
      outlined
      dense
      clearable
      emit-value
      map-options
      :options="kinds"
      :label="t('journal.kind')"
    />
    <q-select
      v-model="pending.author"
      outlined
      dense
      clearable
      emit-value
      map-options
      :options="authors"
      :label="t('journal.project.author')"
    />
    <q-select
      v-model="pending.agentName"
      outlined
      dense
      clearable
      :options="agentOptions"
      :loading="optionsLoading"
      :label="t('journal.project.agentName')"
    />
    <q-select
      v-model="pending.model"
      outlined
      dense
      clearable
      :options="modelOptions"
      :loading="optionsLoading"
      :label="t('journal.context.model')"
    />
    <p v-if="optionsError" class="text-negative text-caption q-ma-none">{{
      t('journal.project.optionsError', { message: optionsError })
    }}</p>
    <q-input
      v-model="pending.createdFrom"
      outlined
      dense
      clearable
      stack-label
      type="date"
      :max="pending.createdTo ?? undefined"
      :label="t('artifacts.createdFrom')"
    />
    <q-input
      v-model="pending.createdTo"
      outlined
      dense
      clearable
      stack-label
      type="date"
      :min="pending.createdFrom ?? undefined"
      :label="t('artifacts.createdTo')"
      :error="rangeInvalid"
      :error-message="t('journal.project.invalidRange')"
    />
  </FilterDialog>
</template>

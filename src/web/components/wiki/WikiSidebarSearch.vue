<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { mdiMagnify } from '@mdi/js'

const query = defineModel<string>({ required: true })
const scope = defineModel<'wiki' | 'all'>('scope', { required: true })
const emit = defineEmits<{ search: [] }>()
const { t } = useI18n()
const scopeOptions = computed(() => [
  { value: 'wiki', label: t('wiki.scope.wiki') },
  { value: 'all', label: t('wiki.scope.all') }
])

// The clear button of QInput sends null, and the store expects a string.
function onInput(value: string | number | null) {
  query.value = String(value ?? '')
  emit('search')
}
</script>
<template>
  <div class="q-px-sm q-pb-sm">
    <q-input
      :model-value="query"
      dense
      outlined
      clearable
      debounce="300"
      :placeholder="t('wiki.search')"
      :clear-icon="undefined"
      @update:model-value="onInput"
    >
      <template #prepend>
        <q-icon class="app-icon-neutral" :name="mdiMagnify" />
      </template>
    </q-input>
    <q-btn-toggle
      v-if="query"
      v-model="scope"
      dense
      flat
      no-caps
      size="sm"
      class="q-mt-xs"
      :options="scopeOptions"
      @update:model-value="emit('search')"
    />
  </div>
</template>

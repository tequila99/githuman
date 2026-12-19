<script setup lang="ts">
import { computed, onScopeDispose } from 'vue'
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import RefreshButton from '@/components/buttons/RefreshButton.vue'
import SearchInput from '@/components/SearchInput.vue'
import TextButton from '@/components/buttons/TextButton.vue'
import { useArtifactDefinitionsStore } from '@/stores/artifact-definitions-store'
import type { ArtifactType } from '@/api/types'

// Wait for a pause in typing before the server search request.
const SEARCH_DEBOUNCE_MS = 250

const props = defineProps<{
  storeId: string
  selectedId: string | null
  disabled: boolean
}>()
const emit = defineEmits<{
  select: [item: ArtifactType]
  create: []
}>()
const { t } = useI18n()
const definitions = useArtifactDefinitionsStore().forStore(props.storeId)
// The search finds inactive types too; the shared type list is not used here.
const catalog = definitions.openSearch('type')
onScopeDispose(catalog.close)

// The search page type covers tasks too; only types have a label.
const items = computed(() =>
  (catalog.state.page?.items ?? []).filter(
    (item): item is ArtifactType => 'label' in item
  )
)

function search(value: string | null | undefined) {
  void catalog.setText(value ?? '')
}
</script>

<template>
  <div class="artifact-type-list column no-wrap fit">
    <div class="row no-wrap items-center q-pa-sm q-gutter-x-xs">
      <SearchInput
        class="col"
        :debounce="SEARCH_DEBOUNCE_MS"
        :placeholder="t('artifacts.types.search')"
        :aria-label="t('artifacts.types.search')"
        @update:model-value="search"
      />
      <RefreshButton
        :tooltip="t('artifacts.types.refresh')"
        :loading="catalog.state.loading"
        @click="() => catalog.refresh()"
      />
    </div>
    <div class="q-px-sm q-pb-sm">
      <AddButton
        :label="t('artifacts.types.newType')"
        :disable="disabled"
        @click="emit('create')"
      />
    </div>
    <q-separator />
    <div v-if="catalog.state.error" class="q-pa-sm text-negative" role="alert">
      {{ t('artifacts.types.listFailed') }}: {{ catalog.state.error }}
      <TextButton
        :label="t('artifacts.types.refresh')"
        @click="() => catalog.refresh()"
      />
    </div>
    <q-list class="col scroll" separator>
      <q-item
        v-for="item in items"
        :key="item.id"
        clickable
        :active="item.id === selectedId"
        :disable="disabled"
        @click="emit('select', item)"
      >
        <q-item-section>
          <q-item-label>{{ item.label }}</q-item-label>
          <q-item-label caption>{{ item.id }}</q-item-label>
        </q-item-section>
        <q-item-section v-if="!item.active" side>
          <q-badge outline color="grey">
            {{ t('artifacts.definitions.inactive') }}
          </q-badge>
        </q-item-section>
      </q-item>
      <q-item
        v-if="!items.length && !catalog.state.loading && !catalog.state.error"
      >
        <q-item-section class="text-grey">{{
          t('artifacts.types.empty')
        }}</q-item-section>
      </q-item>
      <q-item v-if="catalog.state.page?.nextCursor">
        <q-item-section>
          <TextButton
            :label="t('artifacts.types.loadMore')"
            :disable="catalog.state.loading || catalog.state.stale"
            @click="() => catalog.more()"
          />
        </q-item-section>
      </q-item>
    </q-list>
    <q-inner-loading :showing="catalog.state.loading && !catalog.state.page" />
  </div>
</template>

<style scoped>
.artifact-type-list {
  min-width: 0;
  min-height: 0;
  position: relative;
}
</style>

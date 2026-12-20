<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { mdiShapeOutline, mdiSourceBranch } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import SearchInput from '@/components/SearchInput.vue'
import IconButton from '@/components/buttons/IconButton.vue'
import RefreshButton from '@/components/buttons/RefreshButton.vue'
import { useArtifactsStore } from '@/stores/artifacts-store'
import type { ArtifactSearchItem } from '@/api/types'
import type { ArtifactCatalogFilters } from '@/types/artifacts'
import ArtifactCatalog from './ArtifactCatalog.vue'
import ArtifactFilters from './ArtifactFilters.vue'
import ArtifactStatusBanners from './ArtifactStatusBanners.vue'
import ArtifactTypesDialog from './ArtifactTypesDialog.vue'

const props = defineProps<{
  filters: ArtifactCatalogFilters
  query: string | null
  selectedId: string | undefined
  searchKey: string
  navigationKey: string
  tagOptions: string[]
  active: boolean
}>()
const emit = defineEmits<{
  'update:filters': [filters: ArtifactCatalogFilters]
  'update:query': [query: string | null]
  select: [item: ArtifactSearchItem]
}>()
const { t } = useI18n()
const store = useArtifactsStore()
const typesOpen = shallowRef(false)
// A dialog of another store must not stay open after the store changes.
watch(
  () => store.storeId,
  () => {
    typesOpen.value = false
  }
)
</script>

<template>
  <section class="artifact-catalog-panel column no-wrap fit">
    <div class="q-pa-sm">
      <div class="artifact-catalog-panel__toolbar row items-center">
        <q-space />
        <RefreshButton
          :tooltip="t('artifacts.refresh')"
          :loading="store.loading"
          @click="() => store.reload()"
        />
        <IconButton
          :icon="mdiShapeOutline"
          :tooltip="t('artifacts.types.open')"
          :disable="store.storeId === null"
          @click="typesOpen = true"
        />
        <ArtifactFilters
          :model-value="filters"
          :store-id="store.storeId"
          :navigation-key="navigationKey"
          :tag-options="tagOptions"
          @update:model-value="value => emit('update:filters', value)"
        />
      </div>
      <div class="row no-wrap items-center q-gutter-x-xs">
        <SearchInput
          class="col"
          debounce="300"
          :model-value="query"
          :placeholder="t('artifacts.search')"
          :aria-label="t('artifacts.search')"
          @update:model-value="
            value => emit('update:query', value == null ? null : String(value))
          "
        />
        <IconButton
          size="sm"
          :icon="mdiSourceBranch"
          :tooltip="t('artifacts.groupByTask')"
          :pressed="filters.group === 'task'"
          @click="
            emit('update:filters', {
              ...filters,
              group: filters.group === 'task' ? 'none' : 'task'
            })
          "
        />
      </div>
    </div>
    <q-separator />
    <ArtifactStatusBanners
      :loading="store.loading"
      :error="store.error"
      :stale="store.stale"
      :partial="Boolean(store.catalog?.partial)"
    />
    <ArtifactCatalog
      class="col"
      :items="store.catalog?.items ?? []"
      :selected-id="selectedId"
      :grouping="filters.group"
      :store-id="store.storeId"
      :loading="store.loading"
      :has-more="Boolean(store.catalog?.nextCursor)"
      :disabled="store.stale || Boolean(store.error) || !active"
      :search-key="searchKey"
      :load-more="store.loadMore"
      @select="item => emit('select', item)"
    >
      <template #empty>
        <div v-if="!store.error" class="q-pa-md text-grey">{{
          t('artifacts.empty')
        }}</div>
      </template>
    </ArtifactCatalog>
    <ArtifactTypesDialog
      v-if="store.storeId"
      :key="store.storeId"
      v-model="typesOpen"
      :store-id="store.storeId"
    />
  </section>
</template>

<style scoped>
.artifact-catalog-panel {
  min-width: 0;
  min-height: 0;
}
.artifact-catalog-panel__toolbar :deep(.q-btn) {
  color: #757575;
}
.body--dark .artifact-catalog-panel__toolbar :deep(.q-btn) {
  color: #bdbdbd;
}
.artifact-catalog-panel__toolbar :deep(.q-btn .q-icon) {
  font-size: 20px;
}
</style>

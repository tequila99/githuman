<script setup lang="ts">
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiSidebar } from '@/composables/wiki/use-wiki-sidebar'
import WikiSidebarToolbar from './WikiSidebarToolbar.vue'
import WikiSidebarSearch from './WikiSidebarSearch.vue'
import WikiSidebarSearchResults from './WikiSidebarSearchResults.vue'
import WikiGraphToggle from './WikiGraphToggle.vue'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'
import WikiSidebarTree from './WikiSidebarTree.vue'

defineProps<{ checking: boolean; linting: boolean }>()
const emit = defineEmits<{
  wiki: [id: string]
  graph: [enabled: boolean]
  page: [slug: string, wikiId?: string]
  check: []
  lint: []
  report: []
  query: []
}>()
const store = useWikiStore()
const graph = useWikiGraphStore()
const { groups } = useWikiSidebar(() => store.pages)
</script>
<template>
  <aside class="wiki-sidebar column no-wrap fit">
    <WikiSidebarToolbar
      :folder-selected="!!store.current && !store.slug"
      :checking="checking"
      :linting="linting"
      @create="store.createOpen = true"
      @edit="store.current && store.openEdit(store.current)"
      @check="emit('check')"
      @lint="emit('lint')"
      @report="emit('report')"
      @query="emit('query')"
    />
    <WikiSidebarSearch
      v-model="store.query"
      v-model:scope="store.searchScope"
      @search="store.search()"
    />
    <q-separator />
    <div v-if="store.searchError" class="text-negative q-pa-sm">{{
      store.searchError
    }}</div>
    <q-scroll-area v-if="store.results" class="col">
      <WikiSidebarSearchResults
        :results="store.results"
        :wiki-id="store.wikiId"
        :slug="store.slug"
        @page="(slug, wikiId) => emit('page', slug, wikiId)"
      />
    </q-scroll-area>
    <WikiSidebarTree
      v-else
      class="col"
      :wikis="store.wikis"
      :wiki-id="store.wikiId"
      :groups="groups"
      :error="store.pagesError"
      :page-count="store.pages.length"
      :slug="store.slug"
      @wiki="id => emit('wiki', id)"
      @page="slug => emit('page', slug)"
    />
    <q-separator />
    <WikiGraphToggle
      :model-value="!!store.wikiId && graph.stateOf(store.wikiId).enabled"
      :disabled="!store.wikiId"
      @update:model-value="value => emit('graph', value)"
    />
  </aside>
</template>

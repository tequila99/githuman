<script setup lang="ts">
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiSidebar } from '@/composables/wiki/use-wiki-sidebar'
import WikiSidebarToolbar from './WikiSidebarToolbar.vue'
import WikiSidebarSearch from './WikiSidebarSearch.vue'
import WikiSidebarSearchResults from './WikiSidebarSearchResults.vue'
import WikiSidebarPageGroups from './WikiSidebarPageGroups.vue'

defineProps<{ checking: boolean }>()
const emit = defineEmits<{
  wiki: [id: string]
  page: [slug: string, wikiId?: string]
  create: []
  settings: []
  check: []
  query: []
}>()
const store = useWikiStore()
const { options, groups } = useWikiSidebar(
  () => store.wikis,
  () => store.pages
)
</script>
<template>
  <div class="wiki-sidebar column no-wrap fit">
    <WikiSidebarToolbar
      :options="options"
      :wiki-id="store.wikiId"
      :has-current="!!store.current"
      :checking="checking"
      @wiki="id => emit('wiki', id)"
      @create="emit('create')"
      @settings="emit('settings')"
      @check="emit('check')"
      @query="emit('query')"
    />
    <WikiSidebarSearch
      v-model="store.query"
      v-model:scope="store.searchScope"
      @search="store.search()"
    />
    <q-scroll-area class="col">
      <div v-if="store.searchError" class="text-negative q-pa-sm">{{
        store.searchError
      }}</div>
      <WikiSidebarSearchResults
        v-if="store.results"
        :results="store.results"
        :wiki-id="store.wikiId"
        :slug="store.slug"
        @page="(slug, wikiId) => emit('page', slug, wikiId)"
      />
      <WikiSidebarPageGroups
        v-else
        :groups="groups"
        :error="store.pagesError"
        :has-current="!!store.current"
        :page-count="store.pages.length"
        :slug="store.slug"
        @page="slug => emit('page', slug)"
      />
    </q-scroll-area>
  </div>
</template>

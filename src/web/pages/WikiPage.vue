<script setup lang="ts">
import AppPage from '@/components/AppPage.vue'
import PanelResize from '@/components/PanelResize.vue'
import WikiSidebar from '@/components/wiki/WikiSidebar.vue'
import WikiPageContent from '@/components/wiki/WikiPageContent.vue'
import WikiCheckDialog from '@/components/wiki/WikiCheckDialog.vue'
import WikiLintReportDialog from '@/components/wiki/WikiLintReportDialog.vue'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiRouting } from '@/composables/wiki/use-wiki-routing'
import { useWikiDialogs } from '@/composables/wiki/use-wiki-dialogs'

const store = useWikiStore()
const operations = useWikiOperationsStore()
const {
  wikiLink,
  openWiki,
  openGraph,
  closeGraph,
  openPage,
  openSnapshot,
  view
} = useWikiRouting(store)
const { checking, checkResult, checkOpen, check, linting, reportOpen, lint } =
  useWikiDialogs(store)
function toggleGraph(enabled: boolean) {
  // Without an open wiki the toggle has no target.
  const id = store.wikiId
  if (!id) return
  if (enabled) {
    openGraph(id)
  } else {
    closeGraph(id)
  }
}
</script>
<template>
  <AppPage>
    <PanelResize
      class="fit"
      storage-key="githuman.wikiListWidth"
      :default-width="300"
    >
      <template #panel>
        <WikiSidebar
          :checking="checking"
          :linting="linting"
          @wiki="openWiki"
          @graph="toggleGraph"
          @page="(slug, wikiId) => openPage(slug, wikiId)"
          @check="check"
          @lint="lint"
          @report="reportOpen = true"
          @query="operations.openQuery()"
        />
      </template>
      <template #content>
        <WikiPageContent
          :view="view"
          :list-error="store.listError"
          :loaded="store.loaded"
          :wiki-count="store.wikis.length"
          :page="store.page"
          :slug="store.slug"
          :pages="store.pages"
          :pages-error="store.pagesError"
          :page-missing="store.pageMissing"
          :page-error="store.pageError"
          :wiki-id="store.wikiId"
          :current="store.current"
          :root="store.root"
          :wiki-link="wikiLink"
          @create="store.createOpen = true"
          @page="(slug, heading) => openPage(slug, undefined, heading)"
          @snapshot="openSnapshot"
        />
      </template>
    </PanelResize>
    <WikiCheckDialog
      v-if="checkResult"
      v-model="checkOpen"
      :result="checkResult"
      @page="slug => openPage(slug)"
    />
    <WikiLintReportDialog
      v-model="reportOpen"
      :wiki-id="store.wikiId"
      @page="slug => openPage(slug)"
    />
  </AppPage>
</template>

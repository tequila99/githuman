<script setup lang="ts">
import AppPage from '@/components/AppPage.vue'
import PanelResize from '@/components/PanelResize.vue'
import WikiSidebar from '@/components/wiki/WikiSidebar.vue'
import WikiPageContent from '@/components/wiki/WikiPageContent.vue'
import WikiCreateDialog from '@/components/wiki/WikiCreateDialog.vue'
import WikiSettingsDialog from '@/components/wiki/WikiSettingsDialog.vue'
import WikiDeleteDialog from '@/components/wiki/WikiDeleteDialog.vue'
import WikiCheckDialog from '@/components/wiki/WikiCheckDialog.vue'
import WikiQueryDialog from '@/components/wiki/WikiQueryDialog.vue'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiQueryStore } from '@/stores/wiki-query-store'
import { useWikiRouting } from '@/composables/wiki/use-wiki-routing'
import { useWikiDialogs } from '@/composables/wiki/use-wiki-dialogs'
import { useWikiPageLifecycle } from '@/composables/wiki/use-wiki-page-lifecycle'

const store = useWikiStore()
const query = useWikiQueryStore()
const { wikiLink, openWiki, openPage, openSnapshot } = useWikiRouting(store)
const {
  createOpen,
  settingsOpen,
  deleteOpen,
  checking,
  checkResult,
  checkOpen,
  check,
  deleted
} = useWikiDialogs(store)
useWikiPageLifecycle(store)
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
          @wiki="openWiki"
          @page="(slug, wikiId) => openPage(slug, wikiId)"
          @create="createOpen = true"
          @settings="settingsOpen = true"
          @check="check"
          @query="query.open()"
        />
      </template>
      <template #content>
        <WikiPageContent
          :list-error="store.listError"
          :loaded="store.loaded"
          :wiki-count="store.wikis.length"
          :page="store.page"
          :page-missing="store.pageMissing"
          :page-error="store.pageError"
          :wiki-id="store.wikiId"
          :current="store.current"
          :root="store.root"
          :wiki-link="wikiLink"
          @create="createOpen = true"
          @page="(slug, heading) => openPage(slug, undefined, heading)"
          @snapshot="openSnapshot"
        />
      </template>
    </PanelResize>
    <WikiCreateDialog
      v-model="createOpen"
      @created="wiki => openWiki(wiki.id)"
    />
    <WikiSettingsDialog
      v-if="store.current"
      v-model="settingsOpen"
      :wiki="store.current"
      @delete="deleteOpen = true"
    />
    <WikiDeleteDialog
      v-if="store.current"
      v-model="deleteOpen"
      :wiki="store.current"
      :root="store.root"
      @deleted="deleted"
    />
    <WikiCheckDialog
      v-if="checkResult"
      v-model="checkOpen"
      :result="checkResult"
      @page="slug => openPage(slug)"
    />
    <WikiQueryDialog />
  </AppPage>
</template>

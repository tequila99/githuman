<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import type { Wiki } from '@/api/types'
import { pageRoute } from '@/composables/wiki/use-wiki-routing'
import { useWikiStore } from '@/stores/wiki-store'
import WikiDeleteDialog from './WikiDeleteDialog.vue'
import WikiFormDialog from './WikiFormDialog.vue'

// One owner of the catalog dialogs, so the menu and the page open the same ones.
const { t } = useI18n()
const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const store = useWikiStore()

function deleted(wiki: Wiki) {
  $q.notify({
    type: 'positive',
    message: t('wiki.deleted'),
    position: 'top-right'
  })
  // Another section stays open: only the deleted wiki loses its page.
  if (route.params.wikiId === wiki.id) void router.push({ name: 'wiki' })
}
</script>
<template>
  <WikiFormDialog
    v-model="store.createOpen"
    :wiki="null"
    @saved="wiki => router.push(pageRoute(wiki.id))"
  />
  <WikiFormDialog
    v-if="store.dialogWiki"
    v-model="store.editOpen"
    :wiki="store.dialogWiki"
  />
  <WikiDeleteDialog
    v-if="store.dialogWiki"
    v-model="store.deleteOpen"
    :wiki="store.dialogWiki"
    :root="store.root"
    @deleted="store.dialogWiki && deleted(store.dialogWiki)"
  />
</template>

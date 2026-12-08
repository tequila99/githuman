<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import WikiPageView from './WikiPageView.vue'
import WikiFolder from './WikiFolder.vue'
import type { Wiki, WikiPage, WikiPageSummary } from '@/api/types'
import type { WikiLinkTarget } from '@/utils/markdown'

defineProps<{
  listError: string | null
  loaded: boolean
  wikiCount: number
  slug: string | null
  pages: WikiPageSummary[]
  pagesError: string | null
  page: WikiPage | null
  pageMissing: boolean
  pageError: string | null
  wikiId: string | null
  current: Wiki | null
  root: string
  wikiLink: (target: string, heading: string | null) => WikiLinkTarget
}>()
const emit = defineEmits<{
  create: []
  page: [slug: string, heading: string | null]
  snapshot: [file: string]
}>()
const { t } = useI18n()
</script>
<template>
  <WikiFolder
    v-if="current && !slug && !listError"
    :wiki="current"
    :pages="pages"
    :error="pagesError"
    @page="slug => emit('page', slug, null)"
  />
  <q-scroll-area v-else class="fit">
    <div v-if="listError" class="text-negative q-pa-lg">{{ listError }}</div>
    <div
      v-else-if="loaded && !wikiCount"
      class="q-pa-lg column items-start q-gutter-sm"
    >
      <div class="text-grey">{{ t('wiki.empty') }}</div>
      <AddButton
        color="primary"
        :dense="false"
        :label="t('wiki.new')"
        @click="emit('create')"
      />
    </div>
    <WikiPageView
      v-else-if="page"
      :page="page"
      :wiki-link="wikiLink"
      @page="(slug, heading) => emit('page', slug, heading)"
      @snapshot="file => emit('snapshot', file)"
    />
    <div v-else-if="pageMissing" class="text-grey q-pa-lg">{{
      t('wiki.pageMissing')
    }}</div>
    <div v-else-if="pageError" class="text-negative q-pa-lg">{{
      pageError
    }}</div>
    <div v-else-if="!wikiId" class="text-grey q-pa-lg">{{
      t('wiki.choose')
    }}</div>
    <div v-if="current" class="text-caption text-grey q-px-md q-pb-md">
      {{ t('wiki.root', { path: `${root}/${current.dirSlug}` }) }}
    </div>
  </q-scroll-area>
</template>

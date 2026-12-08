<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { mdiAlertOutline } from '@mdi/js'
import MarkdownContent from '@/components/MarkdownContent.vue'
import type { WikiPage } from '@/api/types'
import type { WikiLinkTarget } from '@/utils/markdown'
import { WIKI_RAW_DIR } from '../../../shared/wiki/constants.ts'
import { formatDateTime } from '@/utils/date'

defineProps<{
  page: WikiPage
  wikiLink: (target: string, heading: string | null) => WikiLinkTarget
}>()
const emit = defineEmits<{
  page: [slug: string, heading: string | null]
  snapshot: [file: string]
}>()
const { t } = useI18n()
function openSource(ref: string, kind: 'snapshot' | 'page') {
  if (kind === 'snapshot') {
    emit('snapshot', ref.slice(WIKI_RAW_DIR.length + 1))
  } else {
    emit('page', ref, null)
  }
}
</script>
<template>
  <article class="wiki-page q-pa-md">
    <header v-if="!page.system" class="q-mb-md">
      <h1 class="text-h5 q-my-none">{{ page.title }}</h1>
      <div
        class="row items-center q-gutter-sm text-caption text-grey-7 q-mt-xs"
      >
        <q-badge
          v-if="page.type"
          outline
          color="primary"
          :label="t(`wiki.type.${page.type}`)"
        />
        <span v-if="page.created"
          >{{ t('wiki.created') }}: {{ formatDateTime(page.created) }}</span
        >
        <span v-if="page.updated"
          >{{ t('wiki.updated') }}: {{ formatDateTime(page.updated) }}</span
        >
        <q-chip
          v-for="tag in page.tags"
          :key="tag"
          dense
          square
          size="sm"
          :label="tag"
        />
      </div>
    </header>
    <q-banner
      v-if="!page.valid"
      dense
      rounded
      class="bg-negative text-white q-mb-md"
    >
      <template #avatar><q-icon :name="mdiAlertOutline" /></template>
      {{ t('wiki.invalidBanner') }}
      <ul class="q-my-xs">
        <li v-for="error in page.errors" :key="error">{{ error }}</li>
      </ul>
    </q-banner>
    <MarkdownContent
      :text="page.body"
      variant="document"
      heading-anchors
      :wiki-link="wikiLink"
      @wiki-link="(slug, heading) => emit('page', slug, heading)"
    />
    <q-separator class="q-my-md" />
    <section v-if="page.sources.length" class="q-mb-md">
      <div class="text-subtitle2">{{ t('wiki.sources') }}</div>
      <ul class="q-my-xs">
        <li v-for="source in page.sources" :key="source.ref">
          <a
            v-if="source.exists"
            href="#"
            @click.prevent="openSource(source.ref, source.kind)"
            >{{ source.ref }}</a
          >
          <span v-else class="text-negative"
            >{{ source.ref }} ({{ t('wiki.sourceMissing') }})</span
          >
        </li>
      </ul>
    </section>
    <section v-if="!page.system">
      <div class="text-subtitle2">{{ t('wiki.backlinks') }}</div>
      <ul v-if="page.backlinks.length" class="q-my-xs">
        <li v-for="link in page.backlinks" :key="link.slug">
          <a href="#" @click.prevent="emit('page', link.slug, null)">{{
            link.title
          }}</a>
        </li>
      </ul>
      <div v-else class="text-grey">{{ t('wiki.noBacklinks') }}</div>
    </section>
  </article>
</template>
<style scoped>
.wiki-page {
  max-width: 860px;
}
</style>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { mdiAlertCircleOutline, mdiFileOutline } from '@mdi/js'
import FolderContent from '@/components/folders/FolderContent.vue'
import type { Wiki, WikiPageSummary } from '@/api/types'

defineProps<{
  wiki: Wiki
  pages: WikiPageSummary[]
  error: string | null
}>()
const emit = defineEmits<{ page: [slug: string] }>()
const { t } = useI18n()
</script>

<template>
  <section class="wiki-folder fit column no-wrap">
    <div class="wiki-folder__path q-pa-lg">{{ wiki.name }}</div>
    <div v-if="error" role="alert" class="text-negative q-px-lg">{{
      error
    }}</div>
    <FolderContent v-else-if="pages.length">
      <q-btn
        v-for="page in pages"
        :key="page.slug"
        flat
        no-caps
        class="folder-item"
        @click="emit('page', page.slug)"
      >
        <span class="column items-center full-width">
          <q-icon
            :name="mdiFileOutline"
            class="app-icon-neutral q-mb-sm"
            size="72px"
          />
          <span class="folder-name">{{ page.title }}</span>
          <span class="text-caption text-grey">{{ page.slug }}.md</span>
          <q-icon
            v-if="!page.valid"
            :name="mdiAlertCircleOutline"
            color="negative"
            size="xs"
          />
        </span>
      </q-btn>
    </FolderContent>
    <div
      v-else
      class="col column items-center justify-center text-grey q-pa-lg"
      >{{ t('wiki.noPages') }}</div
    >
  </section>
</template>

<style scoped>
.wiki-folder {
  min-width: 0;
  min-height: 0;
  font-family: var(--font-agent);
}
.wiki-folder__path {
  overflow-wrap: anywhere;
}
</style>

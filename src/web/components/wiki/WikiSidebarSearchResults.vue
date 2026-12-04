<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { WikiSearchItem } from '@/api/types'

defineProps<{
  results: WikiSearchItem[]
  wikiId: string | null
  slug: string | null
}>()
const emit = defineEmits<{ page: [slug: string, wikiId?: string] }>()
const { t } = useI18n()
</script>
<template>
  <q-list dense>
    <q-item
      v-for="hit in results"
      :key="hit.wikiId + '/' + hit.slug"
      clickable
      :active="hit.wikiId === wikiId && hit.slug === slug"
      @click="emit('page', hit.slug, hit.wikiId)"
    >
      <q-item-section>
        <q-item-label>{{ hit.title }}</q-item-label>
        <q-item-label caption lines="2">
          <span v-if="hit.wikiId !== wikiId">{{ hit.wikiName }} · </span
          >{{ hit.snippet }}</q-item-label
        >
      </q-item-section>
    </q-item>
    <q-item v-if="!results.length">
      <q-item-section class="text-grey">{{
        t('wiki.noResults')
      }}</q-item-section>
    </q-item>
  </q-list>
</template>

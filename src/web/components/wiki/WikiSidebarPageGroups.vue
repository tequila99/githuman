<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { mdiAlertCircleOutline } from '@mdi/js'
import type { WikiPageGroup } from '@/composables/wiki/use-wiki-sidebar'

defineProps<{
  groups: WikiPageGroup[]
  error: string | null
  hasCurrent: boolean
  pageCount: number
  slug: string | null
}>()
const emit = defineEmits<{ page: [slug: string] }>()
const { t } = useI18n()
</script>
<template>
  <div v-if="error" class="text-negative q-pa-sm">{{ error }}</div>
  <div v-else-if="hasCurrent && !pageCount" class="text-grey q-pa-sm">{{
    t('wiki.noPages')
  }}</div>
  <q-list v-for="group in groups" :key="group.key" dense>
    <q-item-label header>{{ group.label }}</q-item-label>
    <q-item
      v-for="page in group.pages"
      :key="page.slug"
      clickable
      :active="page.slug === slug"
      @click="emit('page', page.slug)"
    >
      <q-item-section>
        <q-item-label lines="1">{{ page.title }}</q-item-label>
      </q-item-section>
      <q-item-section v-if="!page.valid" side>
        <q-icon color="negative" :name="mdiAlertCircleOutline" />
      </q-item-section>
    </q-item>
  </q-list>
</template>

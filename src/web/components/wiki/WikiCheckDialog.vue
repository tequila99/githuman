<script setup lang="ts">
import DialogHeader from '@/components/DialogHeader.vue'
import WikiFindingList from './WikiFindingList.vue'
import { useI18n } from 'vue-i18n'
import type { WikiCheck } from '@/api/types'

defineProps<{ result: WikiCheck }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ page: [slug: string] }>()
const { t } = useI18n()
</script>
<template>
  <q-dialog v-model="open">
    <q-card class="wiki-check-dialog">
      <DialogHeader
        :title="t('wiki.checkTitle')"
        :close-label="t('common.close')"
      />
      <q-card-section class="q-pt-none">
        <div v-if="result.indexRebuilt" class="text-positive q-mb-sm">{{
          t('wiki.indexRebuilt')
        }}</div>
        <div v-if="result.fixedPages.length" class="text-positive q-mb-sm">{{
          t('wiki.titlesFixed', { pages: result.fixedPages.join(', ') })
        }}</div>
        <div v-if="!result.findings.length">{{ t('wiki.checkClean') }}</div>
        <WikiFindingList
          v-else
          :findings="result.findings"
          @page="
            slug => {
              emit('page', slug)
              open = false
            }
          "
        />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.wiki-check-dialog {
  width: 640px;
  max-width: 92vw;
}
</style>

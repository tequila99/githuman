<script setup lang="ts">
import DialogHeader from '@/components/DialogHeader.vue'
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
        <div v-if="!result.findings.length">{{ t('wiki.checkClean') }}</div>
        <q-list v-else dense separator>
          <q-item
            v-for="(finding, index) in result.findings"
            :key="index"
            :clickable="Boolean(finding.slug)"
            @click="
              finding.slug && (emit('page', finding.slug), (open = false))
            "
          >
            <q-item-section>
              <q-item-label>
                <q-badge
                  :color="finding.severity === 'error' ? 'negative' : 'warning'"
                  :label="t(`wiki.severity.${finding.severity}`)"
                />
                {{ t(`wiki.findings.${finding.code}`) }}
                <span v-if="finding.slug" class="text-weight-medium">
                  · {{ finding.slug }}</span
                >
                <span v-if="finding.target"> → {{ finding.target }}</span>
              </q-item-label>
              <q-item-label caption>{{ finding.message }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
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

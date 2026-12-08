<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { WikiFinding } from '@/api/types'

defineProps<{ findings: WikiFinding[] }>()
const emit = defineEmits<{ page: [slug: string] }>()
const { t } = useI18n()
</script>
<template>
  <q-list dense separator>
    <q-item
      v-for="(finding, index) in findings"
      :key="index"
      :clickable="Boolean(finding.slug)"
      @click="finding.slug && emit('page', finding.slug)"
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
</template>

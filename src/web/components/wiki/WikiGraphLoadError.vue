<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { errorMessage } from '@/utils/error-message'

// Vue passes the load error of the async graph component.
defineProps<{ error?: unknown }>()
const { t } = useI18n()
</script>

<template>
  <div class="text-negative q-pa-lg" data-testid="wiki-graph-load-error">
    {{ t('wiki.graph.error', { message: errorMessage(error) }) }}
  </div>
</template>

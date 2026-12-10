<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{ disabled?: boolean }>()
const enabled = defineModel<boolean>({ default: false })
const { t } = useI18n()
</script>

<template>
  <q-item :disable="disabled" class="wiki-graph-toggle">
    <q-item-section>
      <q-item-label>{{ t('wiki.graph.toggle') }}</q-item-label>
      <q-item-label caption>{{ t('wiki.graph.toggleCaption') }}</q-item-label>
    </q-item-section>
    <q-item-section side>
      <q-toggle
        v-model="enabled"
        dense
        size="xs"
        :disable="disabled"
        :aria-label="t('wiki.graph.toggle')"
        data-testid="wiki-graph-toggle"
      />
    </q-item-section>
  </q-item>
</template>

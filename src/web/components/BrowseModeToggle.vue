<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{ locked?: boolean }>()
const browseMode = defineModel<boolean>({ default: false })
const { t } = useI18n()
</script>

<template>
  <q-item :disable="locked">
    <q-item-section>
      <q-item-label>
        {{ t('browse.toggle') }}
      </q-item-label>
      <q-item-label v-if="locked" caption>
        {{ t('browse.locked') }}
      </q-item-label>
    </q-item-section>
    <q-item-section side>
      <q-toggle v-model="browseMode" dense size="xs" :disable="locked" />
    </q-item-section>
  </q-item>
</template>

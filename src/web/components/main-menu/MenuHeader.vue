<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import CloseButton from '@/components/buttons/CloseButton.vue'
import { useAppInfoStore } from '@/stores/app-info-store'

defineEmits<{ close: [] }>()

const { t } = useI18n()
const { version } = storeToRefs(useAppInfoStore())
</script>

<template>
  <div class="main-menu__header row items-center no-wrap">
    <div class="main-menu__title ellipsis">{{ t('app.title') }}</div>
    <q-badge v-if="version" outline rounded class="text-primary q-ml-sm">
      v{{ version }}
    </q-badge>
    <q-space />
    <CloseButton :label="t('common.close')" @click="$emit('close')" />
  </div>
</template>

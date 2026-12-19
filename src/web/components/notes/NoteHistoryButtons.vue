<script setup lang="ts">
import { mdiArrowRight } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import BackButton from '@/components/buttons/BackButton.vue'
import IconButton from '@/components/buttons/IconButton.vue'
const router = useRouter()
const { t } = useI18n()
</script>
<template>
  <div class="row no-wrap">
    <BackButton :tooltip="t('notes.back')" @click="router.back()" />
    <IconButton
      :icon="mdiArrowRight"
      :tooltip="t('notes.forward')"
      @click="router.forward()"
    />
  </div>
</template>

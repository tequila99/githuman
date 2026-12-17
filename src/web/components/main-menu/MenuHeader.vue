<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import CloseButton from '@/components/buttons/CloseButton.vue'
import { useAppInfoStore } from '@/stores/app-info-store'
import { useRepositoryStore } from '@/stores/repository-store'

defineEmits<{ close: [] }>()

const { t } = useI18n()
const { version } = storeToRefs(useAppInfoStore())
const { info } = storeToRefs(useRepositoryStore())
</script>

<template>
  <div class="main-menu__header column no-wrap">
    <div class="main-menu__header-row row items-center no-wrap">
      <div class="main-menu__title ellipsis">{{ t('app.title') }}</div>
      <q-badge v-if="version" outline rounded class="text-primary q-ml-sm">
        v{{ version }}
      </q-badge>
      <q-space />
      <CloseButton :label="t('common.close')" @click="$emit('close')" />
    </div>
    <!-- lt-md mirrors gt-sm of repo-info in MainHeader.vue. The line shows in one place at each width. -->
    <div v-if="info" class="main-menu__repo row items-center no-wrap lt-md">
      <span class="main-menu__repo-name">{{ info.name }}</span>
      <template v-if="info.branch">
        <span class="main-menu__repo-separator">/</span>
        <q-badge outline multi-line class="main-menu__repo-branch text-primary">
          {{ info.branch }}
        </q-badge>
      </template>
    </div>
  </div>
</template>

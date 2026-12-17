<script setup lang="ts">
import { mdiShieldAlertOutline } from '@mdi/js'
import { useI18n } from 'vue-i18n'

defineProps<{ title: string; time: string }>()
const { t } = useI18n()
</script>

<template>
  <div
    class="agent-item agent-auto-approved row no-wrap items-center text-grey-6"
  >
    <q-icon :name="mdiShieldAlertOutline" class="app-icon-warning q-mr-xs" />
    <span class="col ellipsis">{{
      t('agent.autoApprove.approved', { title })
    }}</span>
    <span class="agent-item-time q-ml-sm">{{ time }}</span>
  </div>
</template>

<style scoped>
.agent-auto-approved {
  font-size: 11px;
}
.agent-auto-approved :deep(.q-icon) {
  font-size: 14px;
}
</style>

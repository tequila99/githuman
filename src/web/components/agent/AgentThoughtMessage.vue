<script setup lang="ts">
import { mdiHeadOutline } from '@mdi/js'
import { useI18n } from 'vue-i18n'

defineProps<{ text: string; time: string }>()
const { t } = useI18n()
</script>

<template>
  <q-expansion-item
    dense
    dense-toggle
    class="app-icon-expansion agent-item agent-thought text-grey-6"
  >
    <template #header>
      <q-item-section avatar class="agent-thought__icon">
        <q-icon :name="mdiHeadOutline" />
      </q-item-section>
      <q-item-section>{{ t('agent.thinking') }}</q-item-section>
      <q-item-section side class="agent-thought__time">
        <span class="agent-item-time">{{ time }}</span>
      </q-item-section>
    </template>
    <div class="q-px-md q-pb-xs agent-thought__text">{{ text }}</div>
  </q-expansion-item>
</template>

<style scoped>
.agent-thought {
  font-size: 11px;
}
.agent-thought__text {
  font-size: 11px;
  white-space: pre-wrap;
}
.agent-thought :deep(.q-item) {
  min-height: 26px;
  padding: 0 8px;
}
.agent-thought :deep(.q-item__label),
.agent-thought :deep(.q-item__section--main) {
  font-size: 11px;
}
.agent-thought :deep(.q-icon) {
  font-size: 14px;
}
.agent-thought__icon {
  min-width: 22px;
  padding-right: 6px;
}
.agent-thought__time {
  padding-left: 6px;
  color: inherit;
}
</style>

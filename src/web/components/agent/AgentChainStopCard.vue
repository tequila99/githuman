<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { AgentSessionState } from '@/api/types'

defineProps<{
  reason: NonNullable<AgentSessionState['busStops']>[number]['reason']
}>()
const emit = defineEmits<{ answer: [resume: boolean] }>()
const { t } = useI18n()
</script>

<template>
  <q-banner dense class="q-ma-sm bg-warning text-dark">
    {{ t('agent.bus.stopped', { reason: t(`agent.bus.${reason}`) }) }}
    <template #action>
      <q-btn
        flat
        no-caps
        :label="t('agent.bus.resume')"
        @click="emit('answer', true)"
      />
      <q-btn
        flat
        no-caps
        :label="t('agent.bus.pause')"
        @click="emit('answer', false)"
      />
    </template>
  </q-banner>
</template>

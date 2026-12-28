<script setup lang="ts">
import { mdiClose } from '@mdi/js'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useAgentLimitsStore } from '@/stores/agent-limits-store'
import AgentLimitsAgent from './AgentLimitsAgent.vue'

const { t } = useI18n()
const { agents, error, dialogOpen } = storeToRefs(useAgentLimitsStore())
</script>

<template>
  <q-dialog v-model="dialogOpen" :aria-label="t('agentLimits.title')">
    <q-card class="agent-limits">
      <q-card-section class="row items-center no-wrap q-pb-none">
        <div class="text-h6 col">{{ t('agentLimits.title') }}</div>
        <q-btn
          v-close-popup
          flat
          round
          dense
          class="app-icon-control"
          :icon="mdiClose"
          :aria-label="t('common.close')"
        />
      </q-card-section>
      <q-card-section v-if="error" class="text-negative">{{
        error
      }}</q-card-section>
      <q-card-section v-else-if="agents.length === 0">{{
        t('agentLimits.none')
      }}</q-card-section>
      <q-card-section
        v-for="agent in agents"
        :key="agent.presetId"
        class="agent-limits__agent"
      >
        <AgentLimitsAgent :agent="agent" />
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.agent-limits {
  width: 420px;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.agent-limits__agent + .agent-limits__agent {
  border-top: 1px solid rgba(128, 128, 128, 0.3);
}
</style>

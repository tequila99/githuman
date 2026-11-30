<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import { MAX_AGENT_TEMPLATES, type AgentTemplate } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import AgentTemplateDialog from './AgentTemplateDialog.vue'

defineProps<{ disable?: boolean }>()
const emit = defineEmits<{ saved: [template: AgentTemplate] }>()
const { t } = useI18n()
const store = useAgentTemplateStore()
const formOpen = ref(false)
const atLimit = computed(() => store.templates.length >= MAX_AGENT_TEMPLATES)
</script>

<template>
  <AddButton
    :tooltip="
      atLimit
        ? t('agent.templates.limitReached', { max: MAX_AGENT_TEMPLATES })
        : t('agent.templates.create')
    "
    :disable="disable || atLimit"
    @click="formOpen = true"
  />
  <AgentTemplateDialog
    v-if="formOpen"
    v-model="formOpen"
    :template="null"
    @saved="emit('saved', $event)"
  />
</template>

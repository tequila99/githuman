<script setup lang="ts">
import { toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import FormDialogCard from '@/components/FormDialogCard.vue'
import {
  AGENT_TEMPLATE_NAME_MAX,
  AGENT_TEMPLATE_ROLES,
  type AgentTemplate
} from '@/api/types'
import { ROLE_LABELS } from '@/constants/agent-template-roles'
import { useAgentTemplateForm } from '@/composables/use-agent-template-form'
import AgentTemplateLaunchFields from './AgentTemplateLaunchFields.vue'

const props = defineProps<{ template: AgentTemplate | null }>()
const emit = defineEmits<{ saved: [template: AgentTemplate] }>()
const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
const {
  name,
  roles,
  presetId,
  modelId,
  level,
  launchValid,
  busy,
  nameError,
  error,
  canSubmit,
  save
} = useAgentTemplateForm(open, toRef(props, 'template'), saved =>
  emit('saved', saved)
)
</script>

<template>
  <q-dialog v-model="open" persistent>
    <FormDialogCard
      :title="
        template
          ? t('agent.templates.editTitle')
          : t('agent.templates.createTitle')
      "
      :cancel-label="t('agent.newChat.cancel')"
      :submit-label="t('agent.templates.save')"
      :busy="busy"
      :can-submit="canSubmit"
      :error="error"
      @submit="save"
      @cancel="open = false"
    >
      <div class="column q-gutter-y-md">
        <q-input
          v-model="name"
          autofocus
          dense
          outlined
          :maxlength="AGENT_TEMPLATE_NAME_MAX"
          :label="t('agent.templates.name')"
          :error="nameError !== null"
          :error-message="nameError ?? undefined"
          @update:model-value="nameError = null"
        />
        <AgentTemplateLaunchFields
          v-model:preset-id="presetId"
          v-model:model-id="modelId"
          v-model:level="level"
          :open="open"
          :template="template"
          @validity-change="launchValid = $event"
        />
        <q-checkbox
          v-for="role in AGENT_TEMPLATE_ROLES"
          :key="role"
          v-model="roles"
          :val="role"
          :label="t(ROLE_LABELS[role])"
          :disable="busy"
        />
        <div class="text-caption text-grey-6">{{
          t('agent.templates.checkedAtLaunch')
        }}</div>
      </div>
    </FormDialogCard>
  </q-dialog>
</template>

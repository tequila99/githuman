<script setup lang="ts">
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import DeleteButton from '@/components/buttons/DeleteButton.vue'
import EditButton from '@/components/buttons/EditButton.vue'
import RefreshButton from '@/components/buttons/RefreshButton.vue'
import { MAX_AGENT_TEMPLATES } from '@/api/types'
import { useAgentTemplatePicker } from '@/composables/use-agent-template-picker'
import AgentTemplateDialog from './AgentTemplateDialog.vue'

const selected = defineModel<string | null>({ required: true })
defineProps<{ label: string; disable?: boolean }>()
const { t } = useI18n()
const $q = useQuasar()
const {
  formOpen,
  editing,
  options,
  current,
  atLimit,
  error,
  create,
  edit,
  onSaved,
  refresh,
  remove
} = useAgentTemplatePicker(selected)

function confirmDelete() {
  const template = current.value
  if (!template) return
  $q.dialog({
    title: t('agent.templates.deleteTitle'),
    message: t('agent.templates.deleteMessage', { name: template.name }),
    ok: {
      label: t('agent.templates.delete'),
      color: 'negative',
      flat: true,
      noCaps: true
    },
    cancel: { label: t('agent.templates.keep'), flat: true, noCaps: true }
  }).onOk(() => {
    void remove(template)
  })
}
</script>

<template>
  <div>
    <div class="row no-wrap items-start q-gutter-x-xs">
      <q-select
        v-model="selected"
        class="col"
        dense
        outlined
        clearable
        emit-value
        map-options
        :disable="disable"
        :label="label"
        :options="options"
        :hint="t('agent.templates.pickerHint')"
      >
        <template #option="{ itemProps, opt }">
          <q-item v-bind="itemProps">
            <q-item-section>
              <q-item-label>{{ opt.label }}</q-item-label>
              <q-item-label v-if="opt.isDefaultValidator" caption>{{
                t('agent.templates.defaultValidator')
              }}</q-item-label>
              <q-item-label caption>{{ opt.caption }}</q-item-label>
            </q-item-section>
          </q-item>
        </template>
        <template #no-option>
          <q-item>
            <q-item-section class="text-grey-7">{{
              t('agent.templates.none')
            }}</q-item-section>
          </q-item>
        </template>
      </q-select>
      <AddButton
        :tooltip="
          atLimit
            ? t('agent.templates.limitReached', { max: MAX_AGENT_TEMPLATES })
            : t('agent.templates.create')
        "
        :disable="disable || atLimit"
        @click="create"
      />
      <EditButton
        v-if="current"
        :tooltip="t('agent.templates.edit')"
        :aria-label="t('agent.templates.edit')"
        :disable="disable"
        @click="edit"
      />
      <DeleteButton
        v-if="current"
        :tooltip="t('agent.templates.delete')"
        :aria-label="t('agent.templates.delete')"
        :disable="disable"
        @click="confirmDelete"
      />
    </div>
    <div
      v-if="error"
      role="alert"
      class="row items-center text-negative text-caption q-mt-xs"
    >
      <span class="col">{{ error }}</span>
      <RefreshButton :tooltip="t('agent.templates.refresh')" @click="refresh" />
    </div>
    <AgentTemplateDialog
      v-model="formOpen"
      :template="editing ? current : null"
      @saved="onSaved"
    />
  </div>
</template>

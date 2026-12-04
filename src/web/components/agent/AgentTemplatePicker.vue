<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import RefreshButton from '@/components/buttons/RefreshButton.vue'
import { useAgentTemplatePicker } from '@/composables/use-agent-template-picker'
import AgentTemplateAddButton from './AgentTemplateAddButton.vue'

const selected = defineModel<string | null>({ required: true })
const props = defineProps<{
  label: string
  disable?: boolean
  keepMissing?: boolean
  frozenOption?: { label: string; caption: string } | null
}>()
const { t } = useI18n()
const { options, error, onSaved, refresh } = useAgentTemplatePicker(selected)
function selectSaved(template: { id: string }) {
  if (!props.disable) onSaved(template)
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
        :display-value="frozenOption?.label"
        :hint="frozenOption?.caption ?? t('agent.templates.pickerHint')"
      >
        <template #option="{ itemProps, opt }">
          <q-item v-bind="itemProps">
            <q-item-section>
              <q-item-label>{{ opt.label }}</q-item-label>
              <q-item-label v-if="opt.isDefaultValidator" caption>{{
                t('agent.templates.defaultValidator')
              }}</q-item-label>
              <q-item-label v-if="opt.isDefaultLibrarian" caption>{{
                t('agent.templates.defaultLibrarian')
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
        <template #after>
          <AgentTemplateAddButton :disable="disable" @saved="selectSaved" />
        </template>
      </q-select>
    </div>
    <div
      v-if="error"
      role="alert"
      class="row items-center text-negative text-caption q-mt-xs"
    >
      <span class="col">{{ error }}</span>
      <RefreshButton
        :tooltip="t('agent.templates.refresh')"
        :disable="disable"
        @click="refresh(keepMissing)"
      />
    </div>
  </div>
</template>

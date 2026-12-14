<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'
import { useDialogPluginComponent } from 'quasar'
import { useI18n } from 'vue-i18n'
import FormDialogCard from '@/components/FormDialogCard.vue'
import { CHAT_NAME_MAX_LENGTH, uniqueChatName } from '@/api/types'

const props = defineProps<{
  name: string
  /** Names of the other chats. */
  taken: readonly string[]
}>()
defineEmits([...useDialogPluginComponent.emits])
const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
  useDialogPluginComponent()
const { t } = useI18n()
const name = shallowRef(props.name)
const nameInput = useTemplateRef('nameInput')
const trimmed = computed(() => name.value.trim())
// The server adds the same suffix; the hint tells the result before saving.
const unique = computed(() =>
  trimmed.value === '' ? '' : uniqueChatName(trimmed.value, props.taken)
)

function submit() {
  if (trimmed.value !== '') onDialogOK(trimmed.value)
}
</script>

<template>
  <q-dialog ref="dialogRef" @show="nameInput?.select()" @hide="onDialogHide">
    <FormDialogCard
      :title="t('agent.chats.renameTitle')"
      :cancel-label="t('common.cancel')"
      :submit-label="t('agent.chats.renameSave')"
      :can-submit="trimmed !== ''"
      @submit="submit"
      @cancel="onDialogCancel"
    >
      <q-input
        ref="nameInput"
        v-model="name"
        autofocus
        dense
        outlined
        :maxlength="CHAT_NAME_MAX_LENGTH"
        :aria-label="t('agent.chats.renameTitle')"
        :hint="
          unique !== trimmed
            ? t('agent.chats.renameUnique', { name: unique })
            : undefined
        "
      />
    </FormDialogCard>
  </q-dialog>
</template>

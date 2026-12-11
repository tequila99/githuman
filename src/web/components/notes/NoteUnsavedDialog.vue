<script setup lang="ts">
import { useDialogPluginComponent } from 'quasar'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'

defineProps<{ path: string; error: string }>()
defineEmits([...useDialogPluginComponent.emits])
const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
  useDialogPluginComponent()
const { t } = useI18n()
</script>

<template>
  <q-dialog ref="dialogRef" persistent @hide="onDialogHide">
    <q-card class="note-unsaved-dialog">
      <DialogHeader
        :title="t('notes.unsaved.title')"
        :close-label="t('notes.unsaved.stay')"
      />
      <q-card-section>
        <p>{{ t('notes.unsaved.message', { path }) }}</p>
        <p v-if="error" role="alert" class="text-negative">{{ error }}</p>
        <p class="q-mb-none">{{ t('notes.unsaved.keepHint') }}</p>
      </q-card-section>
      <q-card-actions align="right">
        <DialogButton
          :label="t('notes.unsaved.stay')"
          @click="onDialogCancel"
        />
        <DialogButton
          class="text-negative"
          :label="t('notes.unsaved.discard')"
          @click="onDialogOK('discard')"
        />
        <q-btn
          color="primary"
          no-caps
          autofocus
          :label="t('notes.unsaved.keep')"
          @click="onDialogOK('keep')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.note-unsaved-dialog {
  max-width: 560px;
}
</style>

<script setup lang="ts">
import { useDialogPluginComponent } from 'quasar'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'

defineEmits([...useDialogPluginComponent.emits])
const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
  useDialogPluginComponent()
const { t } = useI18n()
</script>

<template>
  <q-dialog ref="dialogRef" persistent @hide="onDialogHide">
    <q-card class="artifact-type-unsaved-dialog">
      <DialogHeader
        :title="t('artifacts.types.unsaved.title')"
        :close-label="t('artifacts.types.unsaved.stay')"
      />
      <q-card-section>{{
        t('artifacts.types.unsaved.message')
      }}</q-card-section>
      <q-card-actions align="right">
        <q-btn
          color="primary"
          no-caps
          autofocus
          :label="t('artifacts.types.unsaved.stay')"
          @click="onDialogCancel"
        />
        <DialogButton
          class="text-negative"
          :label="t('artifacts.types.unsaved.discard')"
          @click="onDialogOK"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.artifact-type-unsaved-dialog {
  max-width: 560px;
}
</style>

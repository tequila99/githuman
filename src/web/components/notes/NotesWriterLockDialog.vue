<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import FormDialogCard from '@/components/FormDialogCard.vue'
import { notesWriterRecovery } from '@/utils/notes/writer-lock-recovery'
import { errorMessage } from '@/utils/error-message'
import type { NotesWriterLock } from '../../../shared/notes/types.ts'

const { t } = useI18n()
const lock = shallowRef<NotesWriterLock | null>(null)
const busy = shallowRef(false)
const error = shallowRef('')
let recover: (() => Promise<void>) | null = null
let resolve: ((confirmed: boolean) => void) | null = null

function finish(confirmed: boolean) {
  const done = resolve
  resolve = null
  recover = null
  lock.value = null
  error.value = ''
  done?.(confirmed)
}
const unregister = notesWriterRecovery.onConfirmation((value, action) => {
  lock.value = value
  recover = action
  error.value = ''
  return new Promise<boolean>(done => {
    resolve = done
  })
})
async function submit() {
  if (busy.value || !recover || error.value) return
  busy.value = true
  try {
    await recover()
    finish(true)
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    busy.value = false
  }
}
onBeforeUnmount(() => {
  unregister()
  finish(false)
})
</script>

<template>
  <q-dialog
    :model-value="lock !== null"
    persistent
    @update:model-value="value => !value && !busy && finish(false)"
  >
    <FormDialogCard
      :title="t('notes.writerLockTitle')"
      :cancel-label="t('notes.writerLockCancel')"
      :submit-label="t('notes.writerLockConfirm')"
      :busy="busy"
      :can-submit="!error"
      :error="error && `${error} ${t('notes.writerLockRetryHint')}`"
      @submit="submit"
      @cancel="finish(false)"
    >
      <p>{{ t('notes.writerLockWarning') }}</p>
      <div class="text-caption">{{ t('notes.writerLockPath') }}</div>
      <div class="text-body2 writer-lock-path">{{ lock?.path }}</div>
    </FormDialogCard>
  </q-dialog>
</template>

<style scoped>
.writer-lock-path {
  overflow-wrap: anywhere;
}
</style>

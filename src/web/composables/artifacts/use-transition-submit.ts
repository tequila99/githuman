import { toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'
import type { ArtifactTransitionPreview } from '@/api/types'
import { useArtifactTransitionStore } from '@/stores/artifact-transition-store'
import { errorMessage } from '@/utils/error-message'
import type { useTransitionValidator } from './use-transition-validator'

/** Sends the confirmed transition and keeps the error of the last attempt. */
export function useTransitionSubmit(options: {
  artifactId: MaybeRefOrGetter<string>
  open: Ref<boolean>
  submitting: Ref<boolean>
  preview: Ref<ArtifactTransitionPreview | null>
  canConfirm: Ref<boolean>
  /** Shared with the dialog, which also clears it on refresh. */
  error: Ref<string | null>
  validator: ReturnType<typeof useTransitionValidator>
}) {
  const { open, submitting, preview, canConfirm, validator, error } = options
  const store = useArtifactTransitionStore()

  watch(
    open,
    value => {
      if (value) error.value = null
    },
    { immediate: true }
  )

  async function confirm() {
    const choice = validator.choice()
    if (!canConfirm.value || !preview.value || !choice) return
    const failedTemplateId = validator.template.value?.id
    submitting.value = true
    error.value = null
    try {
      await store.begin(
        toValue(options.artifactId),
        preview.value.previewId,
        choice
      )
      open.value = false
    } catch (cause) {
      error.value = errorMessage(cause)
      if (failedTemplateId) await validator.recover(failedTemplateId)
    } finally {
      submitting.value = false
    }
  }

  return { confirm }
}

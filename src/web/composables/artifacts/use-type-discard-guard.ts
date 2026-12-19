import { useQuasar } from 'quasar'
import ArtifactTypeUnsavedDialog from '@/components/artifacts/ArtifactTypeUnsavedDialog.vue'
import type { ArtifactTypeEditor } from '@/utils/artifact-type-editor'

/**
 * Lets the user leave the type form. A form with unsaved input asks first;
 * a running save refuses, because its answer would land on the next form.
 */
export function useTypeDiscardGuard(editor: ArtifactTypeEditor) {
  const $q = useQuasar()

  function confirmDiscard(): Promise<boolean> {
    return new Promise(resolve => {
      $q.dialog({ component: ArtifactTypeUnsavedDialog })
        .onOk(() => resolve(true))
        .onCancel(() => resolve(false))
    })
  }

  /** Resolves true when the caller may replace or close the form. */
  async function mayLeave(): Promise<boolean> {
    if (!editor.canClose.value) return false
    return editor.dirty.value ? await confirmDiscard() : true
  }

  return { mayLeave }
}

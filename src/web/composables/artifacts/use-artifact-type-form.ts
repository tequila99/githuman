import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ARTIFACT_TYPE_LABEL_MAX_LENGTH,
  DEFAULT_ARTIFACT_TYPE_ID
} from '../../../shared/artifacts/constants.ts'
import type { ArtifactTypeEditor } from '@/utils/artifact-type-editor'

/**
 * Derives what the type form shows from the editor state: the field errors,
 * the save rule and the reload hint. The editor keeps the input itself.
 */
export function useArtifactTypeForm(editor: ArtifactTypeEditor) {
  const { t } = useI18n()
  const state = editor.state
  const creating = computed(() => state.mode === 'create')
  const isDefault = computed(() => state.id === DEFAULT_ARTIFACT_TYPE_ID)
  // An untouched empty ID is not an error yet; a rejected save makes it one.
  const idError = computed(
    () =>
      creating.value &&
      (state.id !== '' || state.failure === 'invalid') &&
      editor.issue.value === 'id'
  )
  const labelError = computed(() => {
    const label = state.input.label.trim()
    if (label.length > ARTIFACT_TYPE_LABEL_MAX_LENGTH) {
      return t('artifacts.types.labelTooLong', {
        max: ARTIFACT_TYPE_LABEL_MAX_LENGTH
      })
    }
    return state.failure === 'invalid' && !label
      ? t('artifacts.types.labelEmpty')
      : ''
  })
  const canSave = computed(
    () => editor.dirty.value && !editor.issue.value && !editor.saveBlocked.value
  )
  const showReload = computed(
    () =>
      !creating.value &&
      (state.failure === 'versionConflict' || state.staleRemote)
  )

  function save() {
    void editor.save()
  }

  return {
    creating,
    isDefault,
    idError,
    labelError,
    canSave,
    showReload,
    save
  }
}

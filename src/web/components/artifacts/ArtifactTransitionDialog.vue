<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SaveButton from '@/components/buttons/SaveButton.vue'
import { useArtifactTransitionPreview } from '@/composables/artifacts/use-artifact-transition-preview'
import { useTransitionSubmit } from '@/composables/artifacts/use-transition-submit'
import { useTransitionValidator } from '@/composables/artifacts/use-transition-validator'
import ArtifactTransitionConsequences from './ArtifactTransitionConsequences.vue'
import ArtifactTransitionStatus from './ArtifactTransitionStatus.vue'
import ArtifactTransitionValidatorFields from './ArtifactTransitionValidatorFields.vue'
import type { Artifact } from '@/api/types'

const props = withDefaults(
  defineProps<{
    artifactId: string
    target: Artifact['status'] | null
    /** False while the document body is not verified; a new start is refused. */
    contentReady?: boolean
  }>(),
  { contentReady: true }
)
const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
const submitting = shallowRef(false)
// The user opens the picker to replace the default validator.
const changing = shallowRef(false)
// The submit error is shared: the validator hides its picker only while it is empty.
const submitError = shallowRef<string | null>(null)
const validator = useTransitionValidator(open, submitError)
const {
  templateId,
  template,
  presets,
  shownPresetId,
  defaultSelected,
  loading: loadingDefault
} = validator
const {
  preview,
  loading,
  expired,
  refreshed,
  error: previewError,
  load
} = useArtifactTransitionPreview(
  () => props.artifactId,
  () => props.target,
  open,
  submitting
)
const canConfirm = computed(
  () =>
    Boolean(preview.value?.canConfirm) &&
    !expired.value &&
    !loading.value &&
    !loadingDefault.value &&
    !submitting.value &&
    props.contentReady &&
    validator.presetAvailable.value
)
const { confirm } = useTransitionSubmit({
  artifactId: () => props.artifactId,
  open,
  submitting,
  preview,
  canConfirm,
  validator,
  error: submitError
})
const error = computed(() => submitError.value ?? previewError.value)

watch(open, isOpen => {
  if (!isOpen) changing.value = false
})

// A body check that fails makes the shown consequences untrustworthy.
watch(
  () => props.contentReady,
  ready => {
    if (!ready && open.value && !submitting.value) open.value = false
  }
)

function refresh() {
  submitError.value = null
  void load()
}
</script>

<template>
  <q-dialog v-model="open" persistent>
    <q-card class="artifact-transition-dialog">
      <DialogHeader
        :title="t('artifacts.transition.dialogTitle')"
        :close-label="t('artifacts.transition.close')"
        :disable-close="submitting"
      />
      <q-card-section class="q-pt-none">
        <ArtifactTransitionConsequences v-if="preview" :preview="preview" />
        <div v-else-if="loading">{{ t('artifacts.transition.loading') }}</div>
        <ArtifactTransitionStatus
          :blockers="preview?.blockers ?? []"
          :refreshed="refreshed"
          :expired="expired"
          :error="error"
        />
      </q-card-section>
      <q-card-section
        v-if="!loadingDefault && defaultSelected && !changing"
        class="q-pt-none row items-center"
      >
        <div class="col">
          {{
            t('artifacts.transition.validatorSelected', {
              name: template?.name
            })
          }}
        </div>
        <DialogButton
          :label="t('artifacts.transition.validatorChange')"
          :disable="submitting"
          @click="changing = true"
        />
      </q-card-section>
      <q-card-section v-else-if="!loadingDefault" class="q-pt-none">
        <ArtifactTransitionValidatorFields
          v-model:template-id="templateId"
          :presets="presets"
          :preset-id="shownPresetId"
          :from-template="template !== null"
          :disable="submitting"
          @select-preset="validator.selectPreset"
        />
      </q-card-section>
      <q-card-actions align="right">
        <DialogButton
          v-if="expired || error"
          :label="t('artifacts.transition.refresh')"
          :disable="loading || submitting"
          @click="refresh"
        />
        <DialogButton
          :label="t('artifacts.transition.no')"
          :disable="submitting"
          @click="open = false"
        />
        <SaveButton
          :label="t('artifacts.transition.yes')"
          :loading="submitting"
          :disable="!canConfirm"
          @click="confirm"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.artifact-transition-dialog {
  min-width: min(32rem, 92vw);
}
</style>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SaveButton from '@/components/buttons/SaveButton.vue'
import { useArtifactTransitionPreview } from '@/composables/artifacts/use-artifact-transition-preview'
import { errorMessage } from '@/utils/error-message'
import { useAgentStore } from '@/stores/agent-store'
import { useArtifactTransitionStore } from '@/stores/artifact-transition-store'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useDefaultValidator } from '@/composables/artifacts/use-default-validator'
import AgentTemplatePicker from '@/components/agent/AgentTemplatePicker.vue'
import ArtifactTransitionConsequences from './ArtifactTransitionConsequences.vue'
import ArtifactTransitionStatus from './ArtifactTransitionStatus.vue'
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
const agent = useAgentStore()
const store = useArtifactTransitionStore()
const templateStore = useAgentTemplateStore()
const submitting = shallowRef(false)
const submitError = shallowRef<string | null>(null)
// The validator that the user picked by hand. A chosen template does not change it.
const presetId = shallowRef<string | null>(null)
const { templateId, loading: loadingDefault } = useDefaultValidator(open)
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
const presets = computed(() => agent.presets)
const template = computed(() => templateStore.byId(templateId.value))
const shownPresetId = computed(() => template.value?.presetId ?? presetId.value)
const error = computed(() => submitError.value ?? previewError.value)
const canConfirm = computed(
  () =>
    Boolean(preview.value?.canConfirm) &&
    !expired.value &&
    !loading.value &&
    !loadingDefault.value &&
    !submitting.value &&
    props.contentReady &&
    presets.value.some(
      item => item.id === shownPresetId.value && item.available
    )
)

watch(
  open,
  value => {
    if (value) {
      presetId.value = store.lastPreset()
      submitError.value = null
    }
  },
  { immediate: true }
)

// A body check that fails makes the shown consequences untrustworthy.
watch(
  () => props.contentReady,
  ready => {
    if (!ready && open.value && !submitting.value) {
      open.value = false
    }
  }
)

function selectPreset(value: string) {
  presetId.value = value
  templateId.value = null
}
function refresh() {
  submitError.value = null
  void load()
}
async function confirm() {
  if (!canConfirm.value || !preview.value || !shownPresetId.value) return
  const current = template.value
  const choice = current
    ? { templateId: current.id, templateRevision: current.revision }
    : { presetId: shownPresetId.value }
  submitting.value = true
  submitError.value = null
  try {
    await store.begin(props.artifactId, preview.value.previewId, choice)
    open.value = false
  } catch (cause) {
    submitError.value = errorMessage(cause)
    if (current) {
      // The template may be changed or deleted: read the list again so the user can fix it.
      await templateStore.load()
      if (!templateStore.byId(current.id)) templateId.value = null
    }
  } finally {
    submitting.value = false
  }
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
      <q-card-section class="q-pt-none">
        <AgentTemplatePicker
          v-model="templateId"
          class="q-mb-md"
          :label="t('artifacts.transition.template')"
          :disable="submitting"
        />
        <q-select
          :model-value="shownPresetId"
          dense
          outlined
          emit-value
          map-options
          option-value="id"
          option-label="title"
          :disable="template !== null"
          :option-disable="item => !item.available"
          :options="presets"
          :label="t('artifacts.transition.validator')"
          :hint="
            template !== null
              ? t('artifacts.transition.validatorFromTemplate')
              : t('artifacts.transition.validatorHint')
          "
          @update:model-value="selectPreset"
        />
        <div
          v-if="!presets.some(item => item.available)"
          class="text-negative q-mt-sm"
          >{{ t('artifacts.transition.validatorNone') }}</div
        >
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

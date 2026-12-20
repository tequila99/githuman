<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ArtifactTypeFormBanners from '@/components/artifacts/ArtifactTypeFormBanners.vue'
import BackButton from '@/components/buttons/BackButton.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import TextButton from '@/components/buttons/TextButton.vue'
import { useArtifactTypeForm } from '@/composables/artifacts/use-artifact-type-form'
import type { ArtifactTypeEditor } from '@/utils/artifact-type-editor'

const props = defineProps<{
  editor: ArtifactTypeEditor
  // A narrow screen shows the form instead of the list and needs a way back.
  narrow: boolean
}>()
const emit = defineEmits<{ back: [] }>()
const { t } = useI18n()
const state = props.editor.state
const { creating, isDefault, idError, labelError, canSave, showReload, save } =
  useArtifactTypeForm(props.editor)
</script>

<template>
  <form
    class="artifact-type-form column no-wrap q-pa-md q-gutter-y-md"
    @submit.prevent="save"
  >
    <div class="row items-center no-wrap">
      <BackButton
        v-if="narrow"
        class="q-mr-sm"
        :tooltip="t('artifacts.types.back')"
        :disable="state.busy"
        @click="emit('back')"
      />
      <div class="text-subtitle1">{{
        creating
          ? t('artifacts.types.createTitle')
          : t('artifacts.types.editTitle')
      }}</div>
    </div>
    <q-input
      :model-value="state.id"
      outlined
      dense
      autocomplete="off"
      :label="t('artifacts.types.id')"
      :readonly="!creating || state.busy"
      :hint="creating ? t('artifacts.types.idHint') : undefined"
      :error="idError"
      :error-message="t('artifacts.types.idInvalid')"
      @update:model-value="value => editor.edit({ id: String(value ?? '') })"
    />
    <q-input
      :model-value="state.input.label"
      outlined
      dense
      autocomplete="off"
      :label="t('artifacts.types.label')"
      :readonly="state.busy"
      :error="Boolean(labelError)"
      :error-message="labelError"
      @update:model-value="value => editor.edit({ label: String(value ?? '') })"
    />
    <div>
      <q-toggle
        :model-value="state.input.active"
        :label="t('artifacts.types.active')"
        :disable="state.busy || isDefault"
        @update:model-value="value => editor.edit({ active: value })"
      />
      <div class="text-caption text-grey">{{
        isDefault
          ? t('artifacts.types.genericActive')
          : t('artifacts.types.activeHint')
      }}</div>
    </div>
    <ArtifactTypeFormBanners :editor="editor" @retry="save" />
    <div class="row items-center q-gutter-x-sm">
      <TextButton
        v-if="showReload"
        :label="t('artifacts.types.reload')"
        :disable="state.busy"
        @click="() => editor.reload()"
      />
      <q-space />
      <SubmitButton
        :label="
          creating ? t('artifacts.types.create') : t('artifacts.types.save')
        "
        :loading="state.busy"
        :disable="!canSave"
      />
    </div>
  </form>
</template>

<style scoped>
.artifact-type-form {
  min-width: 0;
}
</style>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import ArtifactTypeForm from '@/components/artifacts/ArtifactTypeForm.vue'
import ArtifactTypeList from '@/components/artifacts/ArtifactTypeList.vue'
import { useTypeDiscardGuard } from '@/composables/artifacts/use-type-discard-guard'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'
import { useArtifactDefinitionsStore } from '@/stores/artifact-definitions-store'
import type { ArtifactType } from '@/api/types'

const props = defineProps<{ storeId: string }>()
const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
const workspace = useWorkspaceNavigation()
const definitions = useArtifactDefinitionsStore().forStore(props.storeId)
const editor = definitions.typeEditor
const { mayLeave } = useTypeDiscardGuard(editor)
const narrow = computed(() => workspace.narrow.value)
// A narrow screen shows the list or the form, one at a time.
const formShown = shallowRef(false)
const selectedId = computed(() =>
  editor.state.mode === 'edit' ? editor.state.id : null
)
let release: (() => void) | null = null

// The dialog keeps the definitions live while it is open. Without this, a
// hidden narrow panel would not refresh the list or the open type.
function retainDefinitions() {
  release?.()
  release = definitions.retain()
  void definitions.types.setActive(true)
}
function releaseDefinitions() {
  release?.()
  release = null
}
onScopeDispose(releaseDefinitions)

// Quasar asks to hide on Esc and on a click outside; the form decides.
async function requestClose() {
  if (!(await mayLeave())) return
  if (editor.dirty.value) editor.startCreate()
  formShown.value = false
  open.value = false
}
function onModel(value: boolean) {
  if (value) {
    open.value = true
  } else {
    void requestClose()
  }
}
async function pick(item: ArtifactType) {
  if (editor.state.mode !== 'edit' || editor.state.id !== item.id) {
    if (!(await mayLeave())) return
    editor.startEdit(definitions.typeLabels.get(item.id) ?? item)
  }
  formShown.value = true
}
async function create() {
  if (editor.state.mode !== 'create' || editor.dirty.value) {
    if (!(await mayLeave())) return
    editor.startCreate()
  }
  formShown.value = true
}
async function back() {
  if (await mayLeave()) {
    if (editor.dirty.value) editor.startCreate()
    formShown.value = false
  }
}
</script>

<template>
  <q-dialog
    :model-value="open"
    :persistent="editor.state.busy"
    :maximized="narrow"
    @update:model-value="onModel"
    @before-show="retainDefinitions"
    @hide="releaseDefinitions"
  >
    <q-card
      class="column no-wrap"
      :class="{ 'app-dialog-large artifact-types-dialog': !narrow }"
    >
      <DialogHeader
        manual
        :title="t('artifacts.types.title')"
        :close-label="t('artifacts.types.close')"
        :disable-close="!editor.canClose.value"
        @close="requestClose"
      />
      <q-separator />
      <div class="col row no-wrap artifact-types-dialog__body">
        <ArtifactTypeList
          v-show="!narrow || !formShown"
          class="artifact-types-dialog__list"
          :class="{ 'artifact-types-dialog__list--wide': !narrow }"
          :store-id="storeId"
          :selected-id="selectedId"
          :disabled="editor.state.busy"
          @select="pick"
          @create="create"
        />
        <q-separator v-if="!narrow" vertical />
        <div
          v-show="!narrow || formShown"
          class="col artifact-types-dialog__form"
        >
          <ArtifactTypeForm :editor="editor" :narrow="narrow" @back="back" />
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.artifact-types-dialog {
  --app-dialog-height: 36rem;
}
.artifact-types-dialog__body {
  min-height: 0;
}
.artifact-types-dialog__list {
  min-width: 0;
  flex: 1 1 0;
}
.artifact-types-dialog__list--wide {
  flex: 0 0 18rem;
}
.artifact-types-dialog__form {
  min-width: 0;
  overflow-y: auto;
}
</style>

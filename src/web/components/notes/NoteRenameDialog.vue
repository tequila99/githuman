<script setup lang="ts">
import type { NotesBatchItem } from '../../../shared/notes/types.ts'
import { useNotesSelectionStore } from '@/stores/notes-selection-store'
import {
  noteBasename,
  noteParentPath
} from '../../../shared/notes/note-path.ts'
import { useConfirmRootMove } from '@/composables/notes/use-confirm-root-move'
import { noteFolderOptions } from '@/utils/notes/entry-actions'
import { validNoteEntryName } from '@/utils/notes/entry-name'
import { computed, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotesStore } from '@/stores/notes-store'
const props = defineProps<{
  path: string
  folder: boolean
  move?: boolean
  items?: NotesBatchItem[]
}>()
const emit = defineEmits<{
  close: []
  renamed: [path: string, target: string]
}>()
const store = useNotesStore()
const selection = useNotesSelectionStore()
const confirmRootMove = useConfirmRootMove()
const { t } = useI18n()
const basename = noteBasename(props.path)
const name = shallowRef(
  props.folder ? basename : basename.replace(/\.md$/i, '')
)
const nameInput = useTemplateRef('nameInput')
const parent = shallowRef(noteParentPath(props.path))
const busy = shallowRef(false)
const error = shallowRef('')
const options = computed(() =>
  props.items?.length
    ? noteFolderOptions(
        store.index.entries,
        props.path,
        props.folder,
        t('notes.root')
      ).map(option => ({
        ...option,
        disable:
          option.disable ||
          props.items!.some(
            item =>
              item.folder &&
              (option.value === item.path ||
                option.value.startsWith(item.path + '/'))
          )
      }))
    : props.move
      ? noteFolderOptions(
          store.index.entries,
          props.path,
          props.folder,
          t('notes.root')
        )
      : []
)
const actionLabel = computed(() =>
  t(props.move ? 'notes.move' : 'notes.rename')
)
const expectedId = store.index.entries.find(
  entry => entry.path === props.path && !entry.folder
)?.id
const valid = computed(() =>
  props.move
    ? options.value.some(
        option => option.value === parent.value && !option.disable
      )
    : validNoteEntryName(name.value)
)
// Move starts in the current folder. That folder is not a valid target, but it is not an error yet.
const hint = computed(() => {
  if (valid.value) return ''
  if (!props.move) return 'notes.invalidName'
  return parent.value === noteParentPath(props.path)
    ? ''
    : 'notes.chooseDestination'
})
async function submit() {
  if (!valid.value || busy.value) return
  busy.value = true
  const value = name.value.trim()
  const filename = props.move
    ? basename
    : props.folder || /\.md$/i.test(value)
      ? value
      : value + '.md'
  try {
    if (
      props.move &&
      !parent.value &&
      !(await confirmRootMove(props.path, props.folder, props.items?.length))
    ) {
      return
    }
    await store.refresh()
    if (!valid.value) return
    const target = [parent.value, filename].filter(Boolean).join('/')
    if (props.items?.length) {
      if (await store.moveItems(props.items, parent.value)) {
        for (const item of props.items) {
          emit(
            'renamed',
            item.path,
            [parent.value, noteBasename(item.path)].filter(Boolean).join('/')
          )
        }
        selection.clear()
        emit('close')
      } else {
        error.value = store.error
      }
      return
    }
    if (
      await store.rename(
        props.path,
        filename,
        props.folder,
        target,
        expectedId,
        true
      )
    ) {
      emit('renamed', props.path, target)
      emit('close')
    } else {
      error.value = store.error
    }
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <q-dialog
    :model-value="true"
    :persistent="busy"
    @show="nameInput?.select()"
    @hide="emit('close')"
  >
    <q-card style="width: 360px; max-width: 90vw">
      <q-form @submit="submit">
        <q-card-section class="text-h6">{{ actionLabel }}</q-card-section>
        <q-card-section>
          <q-input
            v-if="!move"
            ref="nameInput"
            v-model="name"
            autofocus
            dense
            outlined
            :label="t('notes.newName')"
            :disable="busy"
          />
          <q-select
            v-else
            v-model="parent"
            :options="options"
            emit-value
            map-options
            dense
            outlined
            autofocus
            :label="t('notes.destinationFolder')"
            :disable="busy"
          />
          <div v-if="hint" class="text-negative q-mt-sm">{{ t(hint) }}</div>
          <div v-if="error" role="alert" class="text-negative q-mt-sm">{{
            error
          }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            flat
            :label="t('notes.cancelRename')"
            :disable="busy"
            @click="emit('close')"
          />
          <q-btn
            color="primary"
            :label="actionLabel"
            type="submit"
            :disable="!valid"
            :loading="busy"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

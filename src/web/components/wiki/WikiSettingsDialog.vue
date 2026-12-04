<script setup lang="ts">
import FormDialogCard from '@/components/FormDialogCard.vue'
import TextButton from '@/components/buttons/TextButton.vue'
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import {
  WIKI_DESCRIPTION_MAX,
  WIKI_INSTRUCTIONS_MAX,
  WIKI_NAME_MAX,
  WIKI_NEW_PAGE_LIMIT_MAX
} from '../../../shared/wiki/constants.ts'
import type { Wiki } from '@/api/types'
import { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'

const props = defineProps<{ wiki: Wiki }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ delete: [] }>()
const { t } = useI18n()
const $q = useQuasar()
const store = useWikiStore()
const name = shallowRef('')
const description = shallowRef('')
const instructions = shallowRef('')
const limit = shallowRef(1)
const busy = shallowRef(false)
const error = shallowRef<string | null>(null)

function reset() {
  name.value = props.wiki.name
  description.value = props.wiki.description
  instructions.value = props.wiki.instructions
  limit.value = props.wiki.newPageLimit
  error.value = null
}
async function submit() {
  if (!name.value.trim() || busy.value) return
  busy.value = true
  error.value = null
  try {
    // The revision from the opened form protects against a lost concurrent edit.
    await store.update(props.wiki.id, {
      expectedRevision: props.wiki.revision,
      name: name.value.trim(),
      description: description.value.trim(),
      instructions: instructions.value,
      newPageLimit: Number(limit.value)
    })
    open.value = false
    $q.notify({ type: 'positive', message: t('wiki.saved') })
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <q-dialog v-model="open" :persistent="busy" @before-show="reset">
    <FormDialogCard
      :title="t('wiki.settings')"
      :cancel-label="t('common.cancel')"
      :submit-label="t('wiki.save')"
      :busy="busy"
      :can-submit="Boolean(name.trim())"
      :error="error"
      @submit="submit"
      @cancel="open = false"
    >
      <div class="column q-gutter-sm">
        <q-input
          v-model="name"
          outlined
          :maxlength="WIKI_NAME_MAX"
          :readonly="busy"
          :label="t('wiki.name')"
        />
        <q-input
          v-model="description"
          outlined
          autogrow
          type="textarea"
          :maxlength="WIKI_DESCRIPTION_MAX"
          :readonly="busy"
          :label="t('wiki.description')"
        />
        <q-input
          :model-value="t(`wiki.languages.${wiki.language}`)"
          outlined
          readonly
          :label="t('wiki.language')"
          :hint="t('wiki.languageFixed')"
        />
        <q-input
          v-model="instructions"
          outlined
          autogrow
          type="textarea"
          :maxlength="WIKI_INSTRUCTIONS_MAX"
          :readonly="busy"
          :label="t('wiki.instructions')"
        />
        <q-input
          v-model.number="limit"
          outlined
          type="number"
          :min="1"
          :max="WIKI_NEW_PAGE_LIMIT_MAX"
          :readonly="busy"
          :label="t('wiki.newPageLimit')"
        />
        <div>
          <TextButton
            color="negative"
            :dense="false"
            size="md"
            :disable="busy"
            :label="t('wiki.delete')"
            @click="((open = false), emit('delete'))"
          />
        </div>
      </div>
    </FormDialogCard>
  </q-dialog>
</template>

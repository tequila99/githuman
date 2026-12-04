<script setup lang="ts">
import FormDialogCard from '@/components/FormDialogCard.vue'
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  WIKI_DEFAULT_NEW_PAGE_LIMIT,
  WIKI_DESCRIPTION_MAX,
  WIKI_INSTRUCTIONS_MAX,
  WIKI_NAME_MAX,
  WIKI_NEW_PAGE_LIMIT_MAX
} from '../../../shared/wiki/constants.ts'
import type { Wiki, WikiLanguage } from '@/api/types'
import { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'
import { requestAttempt, type RequestAttempt } from '@/utils/request-attempt'

const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ created: [wiki: Wiki] }>()
const { t } = useI18n()
const store = useWikiStore()
const name = shallowRef('')
const description = shallowRef('')
const language = shallowRef<WikiLanguage>('ru')
const instructions = shallowRef('')
const limit = shallowRef(WIKI_DEFAULT_NEW_PAGE_LIMIT)
const busy = shallowRef(false)
const error = shallowRef<string | null>(null)
// A repeated submit of the same form reuses its request ID: a retry cannot create two wikis.
let attempt: RequestAttempt | null = null

async function submit() {
  if (!name.value.trim() || busy.value) return
  const input = {
    name: name.value.trim(),
    description: description.value.trim(),
    language: language.value,
    instructions: instructions.value,
    newPageLimit: Number(limit.value)
  }
  attempt = requestAttempt(attempt, input)
  busy.value = true
  error.value = null
  try {
    const wiki = await store.create({ ...input, requestId: attempt.requestId })
    attempt = null
    open.value = false
    emit('created', wiki)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
function reset() {
  name.value = ''
  description.value = ''
  instructions.value = ''
  limit.value = WIKI_DEFAULT_NEW_PAGE_LIMIT
  error.value = null
  attempt = null
}
</script>
<template>
  <q-dialog v-model="open" :persistent="busy" @before-show="reset">
    <FormDialogCard
      :title="t('wiki.new')"
      :cancel-label="t('common.cancel')"
      :submit-label="t('common.create')"
      :busy="busy"
      :can-submit="Boolean(name.trim())"
      :error="error"
      @submit="submit"
      @cancel="open = false"
    >
      <div class="column q-gutter-sm">
        <q-input
          v-model="name"
          autofocus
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
        <div>
          <div class="text-caption">{{ t('wiki.language') }}</div>
          <q-option-group
            v-model="language"
            inline
            :disable="busy"
            :options="[
              { value: 'ru', label: t('wiki.languages.ru') },
              { value: 'en', label: t('wiki.languages.en') }
            ]"
          />
          <div class="text-caption text-grey">{{
            t('wiki.languageFixed')
          }}</div>
        </div>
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
      </div>
    </FormDialogCard>
  </q-dialog>
</template>

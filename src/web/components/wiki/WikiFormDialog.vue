<script setup lang="ts">
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import SubmitButton from '@/components/buttons/SubmitButton.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import {
  WIKI_NAME_MAX,
  WIKI_NEW_PAGE_LIMIT_MAX
} from '../../../shared/wiki/constants.ts'
import type { Wiki } from '@/api/types'
import { useWikiForm } from '@/composables/wiki/use-wiki-form'
import WikiFormTextFields from './WikiFormTextFields.vue'

const props = defineProps<{ wiki: Wiki | null }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [wiki: Wiki] }>()
const { t } = useI18n()
const $q = useQuasar()
const {
  name,
  description,
  instructions,
  language,
  limit,
  busy,
  error,
  canSubmit,
  reset,
  save
} = useWikiForm(() => props.wiki)
const languageOptions = computed(() => [
  { value: 'ru', label: t('wiki.languages.ru') },
  { value: 'en', label: t('wiki.languages.en') }
])

async function submit() {
  const wiki = await save()
  if (!wiki) return
  open.value = false
  if (props.wiki) $q.notify({ type: 'positive', message: t('wiki.saved') })
  emit('saved', wiki)
}
</script>
<template>
  <q-dialog v-model="open" :persistent="busy" @before-show="reset">
    <q-card class="wiki-form column no-wrap">
      <q-form class="col column no-wrap" @submit.prevent="submit">
        <DialogHeader
          :title="wiki ? t('wiki.edit') : t('wiki.new')"
          :close-label="t('common.cancel')"
          :disable-close="busy"
        />
        <q-card-section class="col column no-wrap q-pt-none">
          <q-input
            v-model="name"
            autofocus
            dense
            outlined
            :maxlength="WIKI_NAME_MAX"
            :readonly="busy"
            :label="t('wiki.name')"
          />
          <div class="row no-wrap q-gutter-x-sm q-mt-xs">
            <q-select
              v-model="language"
              class="col"
              dense
              outlined
              emit-value
              map-options
              :options="languageOptions"
              :readonly="busy || Boolean(wiki)"
              :label="t('wiki.language')"
              :hint="t('wiki.languageFixed')"
            />
            <q-input
              v-model.number="limit"
              class="col"
              dense
              outlined
              type="number"
              :min="1"
              :max="WIKI_NEW_PAGE_LIMIT_MAX"
              :readonly="busy"
              :label="t('wiki.newPageLimit')"
            />
          </div>
          <WikiFormTextFields
            v-model:description="description"
            v-model:instructions="instructions"
            :open="open"
            :busy="busy"
          />
          <div v-if="error" role="alert" class="text-negative q-mt-sm">{{
            error
          }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <DialogButton
            :disable="busy"
            :label="t('common.cancel')"
            @click="open = false"
          />
          <SubmitButton
            :loading="busy"
            :disable="!canSubmit"
            :label="wiki ? t('wiki.save') : t('common.create')"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.wiki-form {
  width: 560px;
  max-width: 94vw;
  height: 640px;
  max-height: 92vh;
}
</style>

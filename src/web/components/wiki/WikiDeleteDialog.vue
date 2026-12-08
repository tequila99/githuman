<script setup lang="ts">
import FormDialogCard from '@/components/FormDialogCard.vue'
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Wiki } from '@/api/types'
import { useWikiStore } from '@/stores/wiki-store'
import { errorMessage } from '@/utils/error-message'

const props = defineProps<{ wiki: Wiki; root: string }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ deleted: [] }>()
const { t } = useI18n()
const store = useWikiStore()
const typed = shallowRef('')
const busy = shallowRef(false)
const error = shallowRef<string | null>(null)

async function submit() {
  // The server compares the name and the revision again: a rename in another tab stops the deletion.
  if (typed.value !== props.wiki.name || busy.value) return
  busy.value = true
  error.value = null
  try {
    await store.remove(props.wiki, typed.value)
    open.value = false
    emit('deleted')
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <q-dialog
    v-model="open"
    :persistent="busy"
    @before-show="((typed = ''), (error = null))"
  >
    <FormDialogCard
      :title="t('wiki.deleteTitle', { name: wiki.name })"
      :cancel-label="t('common.cancel')"
      :submit-label="t('wiki.delete')"
      :busy="busy"
      :can-submit="typed === wiki.name"
      :error="error"
      @submit="submit"
      @cancel="open = false"
    >
      <p class="text-body2">{{
        t('wiki.deleteHint', { dir: `${root}/${wiki.dirSlug}` })
      }}</p>
      <q-input
        v-model="typed"
        autofocus
        dense
        outlined
        :readonly="busy"
        :label="t('wiki.deleteConfirm')"
      />
    </FormDialogCard>
  </q-dialog>
</template>

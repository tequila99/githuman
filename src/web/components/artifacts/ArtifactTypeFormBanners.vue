<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import TextButton from '@/components/buttons/TextButton.vue'
import type { ArtifactTypeEditor } from '@/utils/artifact-type-editor'

const props = defineProps<{ editor: ArtifactTypeEditor }>()
defineEmits<{ retry: [] }>()
const { t } = useI18n()
const state = props.editor.state
</script>

<template>
  <div v-if="state.failure && state.failure !== 'invalid'" role="alert">
    <q-banner dense rounded class="bg-negative text-white">
      <template v-if="state.failure === 'idTaken'">
        {{ t('artifacts.types.idTaken', { id: state.id }) }}
      </template>
      <template v-else-if="state.failure === 'versionConflict'">
        {{ t('artifacts.types.versionConflict') }}
      </template>
      <template v-else-if="state.failure === 'network'">
        {{ t('artifacts.types.network') }}
      </template>
      <template v-else-if="state.failure === 'foreign'">
        {{ t('artifacts.types.foreign') }}
      </template>
      <div v-if="state.error">
        {{ t('artifacts.types.serverMessage', { message: state.error }) }}
      </div>
      <template #action>
        <TextButton
          v-if="state.failure === 'network'"
          class="text-white"
          :label="t('artifacts.types.retry')"
          :disable="state.busy"
          @click="$emit('retry')"
        />
      </template>
    </q-banner>
  </div>
  <div v-if="state.staleRemote && !state.failure" role="status">
    <q-banner dense rounded class="bg-warning text-black">
      {{ t('artifacts.types.staleRemote') }}
    </q-banner>
  </div>
</template>

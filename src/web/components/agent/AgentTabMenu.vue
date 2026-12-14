<script setup lang="ts">
import { mdiBroom, mdiPencilOutline, mdiTrashCanOutline } from '@mdi/js'
import { useI18n } from 'vue-i18n'
import { canClearChat, type AgentChatEntry } from '@/utils/agent-chat'

defineProps<{ entry: AgentChatEntry }>()
defineEmits<{ rename: []; clear: []; close: [] }>()
const { t } = useI18n()
</script>

<template>
  <q-menu context-menu touch-position>
    <q-list dense style="min-width: 160px">
      <q-item clickable v-close-popup @click="$emit('rename')">
        <q-item-section side class="q-pr-sm"
          ><q-icon class="app-icon-neutral" :name="mdiPencilOutline" size="xs"
        /></q-item-section>
        <q-item-section>{{ t('agent.chats.rename') }}</q-item-section>
      </q-item>
      <q-item
        clickable
        v-close-popup
        :disable="!canClearChat(entry)"
        @click="$emit('clear')"
      >
        <q-item-section side class="q-pr-sm"
          ><q-icon class="app-icon-neutral" :name="mdiBroom" size="xs"
        /></q-item-section>
        <q-item-section>{{ t('agent.chats.clear') }}</q-item-section>
      </q-item>
      <q-item clickable v-close-popup @click="$emit('close')">
        <q-item-section side class="q-pr-sm"
          ><q-icon
            class="app-icon-neutral"
            :name="mdiTrashCanOutline"
            size="xs"
        /></q-item-section>
        <q-item-section>{{ t('agent.chats.delete') }}</q-item-section>
      </q-item>
    </q-list>
  </q-menu>
</template>

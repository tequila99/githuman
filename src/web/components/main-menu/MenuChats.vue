<script setup lang="ts">
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import AddButton from '@/components/buttons/AddButton.vue'
import AgentChatStatusDot from '@/components/agent/AgentChatStatusDot.vue'
import { useAgentStore } from '@/stores/agent-store'
import { AGENT_ICON } from '@/utils/agent-icon'

const { t } = useI18n()
const agentStore = useAgentStore()
const { activeId, panelOpen } = storeToRefs(agentStore)
const chatsOpen = ref(true)
</script>

<template>
  <q-expansion-item
    v-model="chatsOpen"
    expand-separator
    class="app-icon-expansion"
    expand-icon-class="app-icon-neutral"
  >
    <template #header>
      <q-item-section avatar>
        <q-icon class="app-icon-neutral" :name="AGENT_ICON" />
      </q-item-section>
      <q-item-section>{{ t('agent.chats.title') }}</q-item-section>
      <q-item-section v-if="agentStore.canAddChat" side>
        <AddButton
          size="sm"
          :tooltip="t('agent.chats.add')"
          @click.stop="agentStore.openNewChatDialog()"
        />
      </q-item-section>
    </template>

    <q-list dense class="main-menu__sublist">
      <q-item
        v-for="entry in agentStore.list"
        :key="entry.info.id"
        v-ripple
        clickable
        :active="panelOpen && entry.info.id === activeId"
        active-class="text-primary"
        @click="agentStore.openChat(entry.info.id)"
      >
        <q-item-section avatar class="main-menu__sublist-lead">
          <AgentChatStatusDot :entry="entry" />
        </q-item-section>
        <q-item-section class="main-menu__sublist-text">
          <q-item-label lines="1" :title="entry.info.name">{{
            entry.info.name
          }}</q-item-label>
        </q-item-section>
      </q-item>
      <q-item v-if="agentStore.list.length === 0" dense>
        <q-item-section class="text-caption text-grey-6">
          {{ t('agent.chats.empty') }}
        </q-item-section>
      </q-item>
    </q-list>
  </q-expansion-item>
</template>

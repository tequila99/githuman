<script setup lang="ts">
import CloseButton from '@/components/buttons/CloseButton.vue'
import AddButton from '@/components/buttons/AddButton.vue'
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { useAgentStore } from '@/stores/agent-store'
import type { AgentChatEntry } from '@/utils/agent-chat'
import AgentChatStatusDot from './AgentChatStatusDot.vue'
import AgentRenameChatDialog from './AgentRenameChatDialog.vue'
import AgentTabMenu from './AgentTabMenu.vue'
import { useNotifyError } from '@/composables/use-notify-error'

const { t } = useI18n()
const notifyError = useNotifyError()
const $q = useQuasar()
const store = useAgentStore()
// Menus of the tabs by chat id; service chats have no menu.
const menus = new Map<string, InstanceType<typeof AgentTabMenu>>()

function confirmClose(entry: AgentChatEntry) {
  const name = entry.info.name
  $q.dialog({
    title: t('agent.chats.closeTitle'),
    message:
      entry.chat.status === 'busy'
        ? t('agent.chats.closeBusy', { name })
        : t('agent.chats.closeMessage', { name }),
    ok: {
      label: t('agent.chats.close'),
      color: 'negative',
      flat: true,
      noCaps: true
    },
    cancel: { label: t('agent.chats.keep'), flat: true, noCaps: true }
  }).onOk(() => {
    store.closeChat(entry.info.id).catch((err: unknown) => {
      notifyError(t('agent.chats.closeFailed'), err)
    })
  })
}

function rename(entry: AgentChatEntry) {
  const { id, name } = entry.info
  $q.dialog({
    component: AgentRenameChatDialog,
    componentProps: {
      name,
      taken: store.list
        .filter(other => other.info.id !== id)
        .map(other => other.info.name)
    }
  }).onOk((value: string) => {
    if (value === name) return
    store.renameChat(id, value).catch((err: unknown) => {
      notifyError(t('agent.chats.renameFailed'), err)
    })
  })
}

function confirmClear(entry: AgentChatEntry) {
  const { id, name } = entry.info
  $q.dialog({
    title: t('agent.chats.clearTitle'),
    message: t('agent.chats.clearMessage', { name }),
    ok: {
      label: t('agent.chats.clear'),
      color: 'negative',
      flat: true,
      noCaps: true
    },
    cancel: { label: t('common.cancel'), flat: true, noCaps: true }
  }).onOk(() => {
    store.clearChat(id).catch((err: unknown) => {
      notifyError(t('agent.chats.clearFailed'), err)
    })
  })
}

function setMenu(id: string, menu: unknown) {
  if (menu) {
    menus.set(id, menu as InstanceType<typeof AgentTabMenu>)
  } else {
    menus.delete(id)
  }
}

/** The context menu key and Shift+F10 open the tab menu from the keyboard. */
function onTabKeydown(event: KeyboardEvent, id: string) {
  const menuKey =
    event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
  const menu = menus.get(id)
  if (!menuKey || !menu) return
  event.preventDefault()
  menu.show()
}
</script>

<template>
  <div class="agent-tabs row no-wrap items-center">
    <q-tabs
      :model-value="store.activeId ?? undefined"
      dense
      shrink
      no-caps
      outside-arrows
      mobile-arrows
      align="left"
      active-color="primary"
      indicator-color="primary"
      class="agent-tabs__tabs"
      @update:model-value="id => store.selectChat(String(id))"
    >
      <q-tab
        v-for="entry in store.list"
        :key="entry.info.id"
        :name="entry.info.id"
        :ripple="false"
        class="agent-tab"
        @keydown="onTabKeydown($event, entry.info.id)"
      >
        <div class="row items-center no-wrap agent-tab__body">
          <AgentChatStatusDot :entry="entry" class="q-mr-xs" />
          <span class="agent-tab__name ellipsis">{{ entry.info.name }}</span>
          <q-badge
            v-if="entry.chat.busPending"
            class="q-ml-xs"
            color="primary"
            >{{ entry.chat.busPending }}</q-badge
          >
          <span v-if="entry.chat.busWaiting" class="text-caption q-ml-xs">{{
            t('agent.bus.waitingAsk')
          }}</span>
          <CloseButton
            size="xs"
            class="q-ml-xs"
            :label="t('agent.chats.close')"
            @click.stop.prevent="confirmClose(entry)"
          />
          <q-tooltip :delay="TOOLTIP_DELAY_MS">{{ entry.info.name }}</q-tooltip>
        </div>
        <!-- Service chats (validator, wiki) have no actions of their own. -->
        <AgentTabMenu
          v-if="!entry.info.kind"
          :ref="menu => setMenu(entry.info.id, menu)"
          :entry="entry"
          @rename="rename(entry)"
          @clear="confirmClear(entry)"
          @close="confirmClose(entry)"
        />
      </q-tab>
    </q-tabs>
    <AddButton
      v-if="store.canAddChat"
      size="sm"
      class="q-mx-xs"
      :tooltip="t('agent.chats.add')"
      @click="store.openNewChatDialog()"
    />
  </div>
</template>

<style scoped>
.agent-tabs {
  flex: 0 0 auto;
  border-bottom: 1px solid var(--q-separator-color, rgba(128, 128, 128, 0.3));
}
.agent-tabs__tabs {
  min-width: 0;
}
.agent-tab {
  padding: 0 8px;
  text-transform: none;
}
.agent-tab__body {
  max-width: 180px;
  min-width: 0;
}
.agent-tab__name {
  min-width: 0;
  font-size: 13px;
}
</style>

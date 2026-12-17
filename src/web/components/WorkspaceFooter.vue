<script setup lang="ts">
import { mdiFileDocumentOutline, mdiFormatListBulleted } from '@mdi/js'
import { APP_ICONS } from '@/constants/icons'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'
import { useWorkspaceSwipe } from '@/composables/use-workspace-swipe'
import { useAgentStore } from '@/stores/agent-store'
import { useAppInfoStore } from '@/stores/app-info-store'
import { useFileExplorerStore } from '@/stores/file-explorer-store'
import type { WorkspacePane } from '@/utils/workspace-navigation'
import { agentChatStatus } from '@/utils/agent-chat-status'
import { useChatsWithSystemRequests } from '@/composables/use-chat-system-requests'

const { t } = useI18n()
const emit = defineEmits<{ resize: [height: number] }>()
const route = useRoute()
const workspace = useWorkspaceNavigation()
const gestures = useWorkspaceSwipe()
const explorer = useFileExplorerStore()
const appInfo = useAppInfoStore()
const agent = useAgentStore()
const waiting = useChatsWithSystemRequests()
// A request of a chat in a hidden pane opens no dialog. The dot is the only sign of it.
const needsAnswer = computed(() =>
  agent.list.some(
    entry =>
      agentChatStatus(entry.chat, waiting.value.has(entry.info.id)) ===
      'attention'
  )
)
// The tabs show only icons. The page name stays as the accessible name.
const tabs = computed(() =>
  workspace.projection.value.panes.map(name => ({
    name,
    icon:
      name === 'agent'
        ? APP_ICONS.agent
        : name === 'list'
          ? mdiFormatListBulleted
          : mdiFileDocumentOutline,
    ariaLabel:
      name === 'agent'
        ? needsAnswer.value
          ? `${t('nav.agent')}: ${t('agent.chats.needsAnswer')}`
          : t('nav.agent')
        : route.name === 'journal'
          ? t('journal.project.title')
          : route.path.startsWith('/artifacts')
            ? t(name === 'list' ? 'artifacts.title' : 'artifacts.document')
            : route.path.startsWith('/reviews')
              ? t('nav.reviews')
              : name === 'list'
                ? t(
                    route.path.startsWith('/notes')
                      ? 'notes.title'
                      : 'workspace.list'
                  )
                : route.path.startsWith('/notes')
                  ? t('workspace.note')
                  : explorer.browseMode
                    ? t('workspace.file')
                    : t(
                        appInfo.repositoryAvailable
                          ? 'nav.changes'
                          : 'nav.files'
                      )
  }))
)
</script>
<template>
  <q-footer
    v-touch-swipe.horizontal="gestures.swipe"
    @touchstart="gestures.start"
    bordered
    :class="$q.dark.isActive ? 'bg-dark text-white' : 'bg-white text-dark'"
    class="workspace-footer"
  >
    <q-resize-observer @resize="size => emit('resize', size.height)" />
    <q-tabs
      :model-value="workspace.pane.value"
      align="justify"
      active-color="primary"
      indicator-color="primary"
      @update:model-value="
        value => workspace.selectPane(value as WorkspacePane)
      "
    >
      <q-tab
        v-for="tab in tabs"
        :key="tab.name"
        :name="tab.name"
        :icon="tab.icon"
        :aria-label="tab.ariaLabel"
      >
        <q-badge
          v-if="tab.name === 'agent' && needsAnswer"
          floating
          rounded
          color="warning"
          class="workspace-footer__dot"
          aria-hidden="true"
        />
      </q-tab>
    </q-tabs>
  </q-footer>
</template>
<style scoped>
.workspace-footer {
  padding-bottom: env(safe-area-inset-bottom);
}
.workspace-footer :deep(.q-tab) {
  min-height: 48px;
  min-width: 44px;
}
/* The tab content is wider than the icon. These offsets put the dot inside
   the top right corner of the 24px icon, not at the edge of the content. */
.workspace-footer__dot {
  top: 14px;
  right: 8px;
  min-height: 0;
  width: 8px;
  height: 8px;
  padding: 0;
}
.workspace-footer :deep(.q-tab__icon) {
  font-size: 28px;
}
</style>

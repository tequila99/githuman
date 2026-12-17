<script setup lang="ts">
import { mdiFileDocumentOutline, mdiFormatListBulleted } from '@mdi/js'
import { APP_ICONS } from '@/constants/icons'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'
import { useWorkspaceSwipe } from '@/composables/use-workspace-swipe'
import { useAppInfoStore } from '@/stores/app-info-store'
import { useFileExplorerStore } from '@/stores/file-explorer-store'
import type { WorkspacePane } from '@/utils/workspace-navigation'

const { t } = useI18n()
const emit = defineEmits<{ resize: [height: number] }>()
const route = useRoute()
const workspace = useWorkspaceNavigation()
const gestures = useWorkspaceSwipe()
const explorer = useFileExplorerStore()
const appInfo = useAppInfoStore()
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
        ? t('nav.agent')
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
      />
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
.workspace-footer :deep(.q-tab__icon) {
  font-size: 28px;
}
</style>

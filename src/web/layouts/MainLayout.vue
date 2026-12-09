<script setup lang="ts">
import WindowHost from '@/components/windows/WindowHost.vue'
import { storeToRefs } from 'pinia'
import {
  onMounted,
  onUnmounted,
  useTemplateRef,
  nextTick,
  watch,
  ref,
  computed
} from 'vue'
import { type QPageContainer, useQuasar } from 'quasar'
import { registerPageElement } from '@/utils/windows/window-elements'
import { useRepositoryStore } from '@/stores/repository-store'
import { useServerEvents } from '@/composables/use-server-events'
import { useAgentStore } from '@/stores/agent-store'
import { useNavDrawer } from '@/composables/use-nav-drawer'
import { mainMenuWidth } from '@/utils/main-menu'
import AgentSidebar from '@/components/agent/AgentSidebar.vue'
import MainHeader from '@/components/MainHeader.vue'
import ArtifactValidatorChoiceDialog from '@/components/artifacts/ArtifactValidatorChoiceDialog.vue'
import ArtifactActionsDialog from '@/components/artifacts/ArtifactActionsDialog.vue'
import WikiIngestDialog from '@/components/wiki/WikiIngestDialog.vue'
import WikiQueryDialog from '@/components/wiki/WikiQueryDialog.vue'
import WikiCatalogDialogs from '@/components/wiki/WikiCatalogDialogs.vue'
import { useArtifactActions } from '@/composables/artifacts/use-artifact-actions'
import MainMenu from '@/components/MainMenu.vue'
import DeviceRequestDialog from '@/components/devices/DeviceRequestDialog.vue'
import { useAccessStore } from '@/stores/access-store'
import { useWikiOperationNotices } from '@/composables/wiki/use-wiki-operation-notices'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { useWikiStore } from '@/stores/wiki-store'
import { useWikiPageLifecycle } from '@/composables/wiki/use-wiki-page-lifecycle'
import { useWikiOperationPoll } from '@/composables/wiki/use-wiki-operation-poll'
import { isRecord } from '@/utils/guards'
import { createEventBatch } from '@/utils/event-batch'
import { WIKI_REFETCH_WINDOW_MS } from '@/constants/wiki'
import { useWorkspaceCoordinator } from '@/composables/use-workspace-coordinator'
import WorkspaceFooter from '@/components/WorkspaceFooter.vue'
import { useVisibleViewport } from '@/composables/use-visible-viewport'
import { useBodyClass } from '@/composables/use-body-class'
import { provideNarrowWorkspace } from '@/composables/use-row-height'

const page = useTemplateRef<QPageContainer>('page')
const $q = useQuasar()
const workspace = useWorkspaceCoordinator()
provideNarrowWorkspace(() => workspace.narrow.value)
useBodyClass('workspace-narrow', workspace.narrow)
const headerHeight = ref(50)
const footerHeight = ref(64)
const viewport = useVisibleViewport()
// In the narrow layout the agent pane or a window covers the page; both stay mounted.
const pageHidden = computed(
  () =>
    workspace.narrow.value &&
    (workspace.pane.value === 'agent' || Boolean(workspace.window.value))
)
const agentShown = computed(
  () =>
    workspace.narrow.value &&
    workspace.pane.value === 'agent' &&
    !workspace.window.value
)
watch([workspace.pane, workspace.window], async () => {
  if (!workspace.narrow.value) return
  await nextTick()
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
  const target = workspace.window.value
    ? document.querySelector<HTMLElement>(
        `[data-window-id="${workspace.window.value}"]`
      )
    : workspace.pane.value === 'agent'
      ? document.getElementById('workspace-agent')
      : page.value?.$el
  target?.focus({ preventScroll: true })
})
let unregisterPage: (() => void) | undefined
onMounted(() => {
  if (page.value) unregisterPage = registerPageElement(page.value.$el)
})
onUnmounted(() => unregisterPage?.())

const repositoryStore = useRepositoryStore()
const repositoryEvents = useServerEvents(['files:changed'], () => {
  void repositoryStore.fetchInfo()
})
onUnmounted(repositoryEvents.close)

// The menu lists the wikis on every page, so the catalog refreshes in the shell.
useWikiPageLifecycle(useWikiStore())
const wikiOperations = useWikiOperationsStore()
useWikiOperationNotices()
useWikiOperationPoll()
void wikiOperations.load()
// A null key stands for a catch-up that carries no operation id. It needs only
// the list read, and `changed()` reads the list once for each batch.
const wikiOperationBatch = createEventBatch<string | null>(
  keys => void wikiOperations.changed(keys.filter(key => key !== null)),
  WIKI_REFETCH_WINDOW_MS
)
const wikiOperationEvents = useServerEvents(['wiki:operation'], data => {
  // A catch-up after a reconnect carries no data.
  wikiOperationBatch.add(
    isRecord(data) && typeof data.operationId === 'string'
      ? data.operationId
      : null
  )
})
onUnmounted(() => {
  wikiOperationEvents.close()
  wikiOperationBatch.dispose()
})

// One owner of the request queue for the whole shell, so it works on every page (ADR 0116).
const artifactActions = useArtifactActions()
const artifactActionsOpen = ref(false)
const { enabled: agentEnabled } = storeToRefs(useAgentStore())
// Only this machine answers pairing requests (ADR 0079).
const { isLocal } = storeToRefs(useAccessStore())
const {
  open: leftDrawerOpen,
  pinned: leftDrawerPinned,
  toggle: toggleLeftDrawer,
  onResize
} = useNavDrawer()
// One value for the menu and for the room that the agent panel leaves to the page.
const menuWidth = computed(() => mainMenuWidth($q.screen.width))
</script>

<template>
  <q-layout
    view="hHh lpr fFf"
    :class="{
      'workspace--narrow': workspace.narrow.value,
      'workspace--short': viewport.metrics.height < 360
    }"
    @resize="onResize"
  >
    <WindowHost />
    <MainHeader
      v-show="!workspace.window.value"
      @resize="height => (headerHeight = height)"
      :artifact-actions="{
        count: artifactActions.count.value,
        loading: artifactActions.loading.value,
        failed: Boolean(artifactActions.error.value)
      }"
      @toggle-drawer="toggleLeftDrawer"
      @open-artifact-actions="artifactActionsOpen = true"
    />
    <ArtifactActionsDialog
      v-model="artifactActionsOpen"
      :model="artifactActions.model.value"
      :loading="artifactActions.loading.value"
      :error="artifactActions.error.value"
      @retry="artifactActions.retry"
    />
    <ArtifactValidatorChoiceDialog v-if="agentEnabled" />
    <WikiCatalogDialogs />
    <WikiIngestDialog v-if="agentEnabled" />
    <WikiQueryDialog v-if="agentEnabled" />
    <MainMenu v-model="leftDrawerOpen" :width="menuWidth" />
    <AgentSidebar
      v-if="agentEnabled"
      :menu-width="leftDrawerPinned ? menuWidth : 0"
    />
    <DeviceRequestDialog v-if="isLocal" />
    <WorkspaceFooter
      v-if="
        workspace.narrow.value &&
        !workspace.window.value &&
        !viewport.keyboardOpen
      "
      @resize="height => (footerHeight = height)"
    />

    <q-page-container
      ref="page"
      tabindex="-1"
      :inert="pageHidden"
      :aria-hidden="pageHidden"
      :style="pageHidden ? { visibility: 'hidden' } : undefined"
    >
      <router-view />
    </q-page-container>
    <aside
      id="workspace-agent"
      tabindex="-1"
      :inert="!agentShown"
      :aria-hidden="!agentShown"
      class="workspace-agent"
      :style="{
        visibility: agentShown ? 'visible' : 'hidden',
        top: `${viewport.metrics.offsetTop + headerHeight}px`,
        height: `${Math.max(0, viewport.metrics.height - headerHeight - (viewport.keyboardOpen ? 0 : footerHeight))}px`
      }"
    />
  </q-layout>
</template>

<style scoped>
.workspace-agent {
  position: fixed;
  left: 0;
  right: 0;
  min-width: 0;
}
</style>

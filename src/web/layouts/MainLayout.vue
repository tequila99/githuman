<script setup lang="ts">
import WindowHost from '@/components/windows/WindowHost.vue'
import { storeToRefs } from 'pinia'
import { onUnmounted, useTemplateRef, ref, computed, watch } from 'vue'
import { type QPageContainer, useQuasar } from 'quasar'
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
import { useArtifactActionsStore } from '@/stores/artifact-actions-store'
import { useArtifactActions } from '@/composables/artifacts/use-artifact-actions'
import MainMenu from '@/components/MainMenu.vue'
import DeviceRequestDialog from '@/components/devices/DeviceRequestDialog.vue'
import { useAccessStore } from '@/stores/access-store'
import { useWikiShellSync } from '@/composables/wiki/use-wiki-shell-sync'
import { useWorkspaceShell } from '@/composables/use-workspace-shell'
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
const footerHeight = ref(48)
const viewport = useVisibleViewport()
const { pageHidden, agentShown } = useWorkspaceShell(workspace, page)

const repositoryStore = useRepositoryStore()
const repositoryEvents = useServerEvents(['files:changed'], () => {
  void repositoryStore.fetchInfo()
})
onUnmounted(repositoryEvents.close)

useWikiShellSync()

// One owner of the request queue for the whole shell, so it works on every page (ADR 0116).
const artifactActions = useArtifactActions()
const artifactActionsOpen = ref(false)
// A chat card asks for the full scope: open the dialog on that request.
const { openRequest } = storeToRefs(useArtifactActionsStore())
watch(openRequest, request => {
  if (!request) return
  artifactActionsOpen.value = true
  void artifactActions.model.value?.select(request.id)
})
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

<script setup lang="ts">
import { mdiConsoleLine, mdiEyeOutline, mdiSpeedometer } from '@mdi/js'
import {
  TERMINAL_WINDOW_ID,
  PREVIEW_WINDOW_ID,
  LIMITS_APPLICATION_ID
} from '@/constants/windows/constants'
import { computed, onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWindowStore } from '@/stores/windows/window-store'
import { useTerminalStore } from '@/stores/terminal-store'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useApplicationRegistry } from '@/stores/windows/application-registry'
import { useAgentStore } from '@/stores/agent-store'
import { useAgentLimitsStore } from '@/stores/agent-limits-store'
import { useServerEvents } from '@/composables/use-server-events'
import TerminalWindow from '@/components/terminal/TerminalWindow.vue'
import PreviewWindow from '@/components/preview/PreviewWindow.vue'
import AgentLimitsDialog from '@/components/agent/AgentLimitsDialog.vue'
import WindowDock from './WindowDock.vue'
import { useWindowShortcuts } from '@/composables/windows/use-window-shortcuts'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'

const { t } = useI18n()
const { narrow } = useWorkspaceNavigation()
const windows = useWindowStore()
const terminal = useTerminalStore()
const preview = usePreviewStore()
const agents = useAgentStore()
const limits = useAgentLimitsStore()
const registry = useApplicationRegistry()
const applications = computed(() => registry.applications)
const unregisterTerminal = registry.register({
  id: TERMINAL_WINDOW_ID,
  component: TerminalWindow,
  title: () => t('terminal.title'),
  icon: mdiConsoleLine,
  availability: () =>
    terminal.enabled
      ? { enabled: true }
      : { enabled: false, reason: t('terminal.unavailable') },
  badge: () => terminal.sessions.length || null,
  active: () => windows.isActive(TERMINAL_WINDOW_ID),
  activate: () => terminal.show(),
  create: () => terminal.create()
})
const unregisterPreview = registry.register({
  id: PREVIEW_WINDOW_ID,
  component: PreviewWindow,
  title: () => t('windows.preview'),
  icon: mdiEyeOutline,
  availability: () => ({ enabled: true }),
  badge: () => preview.tabs.length || null,
  active: () => windows.isActive(PREVIEW_WINDOW_ID),
  activate: preview.show
})
const unregisterLimits = registry.register({
  id: LIMITS_APPLICATION_ID,
  component: AgentLimitsDialog,
  title: () => t('agentLimits.title'),
  icon: mdiSpeedometer,
  availability: () =>
    limits.agents.length > 0 || limits.error
      ? { enabled: true }
      : { enabled: false, reason: t('agentLimits.none') },
  badge: () => limits.reachedCount || null,
  active: () => limits.dialogOpen,
  activate: limits.show
})
// A server without agent routes answers 404, so the store waits for the agents.
watch(
  () => agents.enabled,
  enabled => {
    if (enabled) limits.start()
  },
  { immediate: true }
)
useWindowShortcuts()
const events = useServerEvents(['files:changed'], preview.invalidateFiles)
onBeforeUnmount(() => {
  events.close()
  unregisterTerminal()
  unregisterPreview()
  unregisterLimits()
})
</script>

<template>
  <template v-for="application in applications" :key="application.id">
    <component v-if="application.component" :is="application.component" />
  </template>
  <WindowDock v-if="!narrow" :applications="applications" />
</template>

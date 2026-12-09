<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useAgentStore } from '@/stores/agent-store'
import AgentChatPanel from '@/components/agent/AgentChatPanel.vue'
import AgentNewChatDialog from '@/components/agent/AgentNewChatDialog.vue'
import { useAppTheme } from '@/composables/use-app-theme'
import { clampWidth, usePanelWidth } from '@/composables/use-panel-width'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'
import { NARROW_WORKSPACE_WIDTH } from '@/utils/workspace-navigation'
import {
  MAX_PANEL_WIDTH,
  MIN_PANEL_WIDTH,
  agentPanelMaxWidth
} from '@/utils/agent-panel-width'

// Provide room for chat messages before the user resizes the panel.
const INITIAL_PANEL_WIDTH = 440
// The drawer switches to overlay mode at the narrow workspace width.
const DRAWER_BREAKPOINT = NARROW_WORKSPACE_WIDTH

// The pinned main menu also takes room from the page.
const props = defineProps<{ menuWidth: number }>()

const { t } = useI18n()
const $q = useQuasar()
const { panelOpen: agentPanelOpen } = storeToRefs(useAgentStore())
const { isDark } = useAppTheme()
const { narrow, pane, window: activeWindow } = useWorkspaceNavigation()

const maxPanelWidth = computed(() =>
  agentPanelMaxWidth($q.screen.width, props.menuWidth)
)
// A resize can select and save only a width that the screen shows.
let resizing = false
// The selected width ignores the window and the menu, so a page reload keeps it.
const agentPanel = usePanelWidth({
  key: 'githuman.agentPanelWidth',
  initial: INITIAL_PANEL_WIDTH,
  min: MIN_PANEL_WIDTH,
  max: () => (resizing ? maxPanelWidth.value : MAX_PANEL_WIDTH)
})
// A narrower window or a pinned menu can leave too little room for the page.
// Then the panel shows narrower, but it keeps the width that the user selected.
const panelWidth = computed(() =>
  clampWidth(agentPanel.width.value, MIN_PANEL_WIDTH, maxPanelWidth.value)
)

// A resize starts from the shown width, not from a wider selected width.
function startFromShownWidth() {
  agentPanel.width.value = panelWidth.value
}

function resize(change: () => void) {
  resizing = true
  try {
    change()
  } finally {
    resizing = false
  }
}

function drag(event: Parameters<typeof agentPanel.drag>[0]) {
  if (event.isFirst) startFromShownWidth()
  resize(() => agentPanel.drag(event))
}

function nudge(direction: 'wider' | 'narrower') {
  startFromShownWidth()
  resize(() => agentPanel.nudge(direction))
}
</script>

<template>
  <q-drawer
    :no-swipe-open="narrow"
    :no-swipe-close="narrow"
    :no-swipe-backdrop="narrow"
    :model-value="!narrow && agentPanelOpen"
    @update:model-value="
      value => {
        if (!narrow) agentPanelOpen = value
      }
    "
    side="right"
    bordered
    :width="panelWidth"
    :breakpoint="DRAWER_BREAKPOINT"
    :dark="isDark"
    :class="{ 'agent-drawer--dragging': agentPanel.dragging.value }"
    class="agent-drawer"
  >
    <Teleport defer to="#workspace-agent" :disabled="!narrow">
      <AgentChatPanel
        :active="narrow ? pane === 'agent' && !activeWindow : agentPanelOpen"
        :autofocus="!narrow"
      />
    </Teleport>
    <div
      v-if="!narrow"
      v-touch-pan.preserveCursor.prevent.mouse.horizontal="drag"
      class="agent-drawer__handle"
      role="separator"
      aria-orientation="vertical"
      tabindex="0"
      :aria-label="t('agent.resize')"
      :aria-valuenow="panelWidth"
      @keydown.left.prevent="nudge('wider')"
      @keydown.right.prevent="nudge('narrower')"
    />
  </q-drawer>

  <AgentNewChatDialog />
</template>

<style scoped>
/*
 * The visible border is the drawer's own `bordered` line, so the handle draws
 * nothing. Its grab area reaches 6px past the border on each side, like the
 * file list splitter. The drawer is the positioning parent: its content box is
 * static, so it does not clip the part that sticks out.
 */
.agent-drawer__handle {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -6px;
  z-index: 10;
  width: 13px;
  cursor: col-resize;
  touch-action: none;
}

.agent-drawer__handle:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

/* No width animation while dragging: the panel must follow the pointer. */
.agent-drawer--dragging {
  transition: none !important;
  user-select: none;
}
</style>

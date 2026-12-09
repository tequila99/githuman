<script setup lang="ts">
import {
  mdiArchiveOutline,
  mdiClipboardTextOutline,
  mdiCommentEditOutline,
  mdiConsoleLine,
  mdiEyeOutline,
  mdiFileDocumentOutline,
  mdiMonitorCellphone,
  mdiNotebookOutline,
  mdiSwapHorizontal,
  mdiWeatherNight,
  mdiWhiteBalanceSunny
} from '@mdi/js'
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useAppTheme } from '@/composables/use-app-theme'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useTerminalStore } from '@/stores/terminal-store'
import { useAgentStore } from '@/stores/agent-store'
import { NAV_BREAKPOINT } from '@/composables/use-nav-drawer'
import AgentTemplateMenu from '@/components/agent/AgentTemplateMenu.vue'
import WikiMenu from '@/components/wiki/WikiMenu.vue'
import DevicesDialog from '@/components/devices/DevicesDialog.vue'
import MenuChats from '@/components/main-menu/MenuChats.vue'
import MenuHeader from '@/components/main-menu/MenuHeader.vue'
import MenuItem from '@/components/main-menu/MenuItem.vue'
import { useAccessStore } from '@/stores/access-store'
import { useAppInfoStore } from '@/stores/app-info-store'
import { useWorkspaceNavigation } from '@/composables/use-workspace-navigation'

const leftDrawerOpen = defineModel<boolean | null>({ required: true })
// The layout computes the width, so the agent panel uses the same value.
defineProps<{ width: number }>()

const { t } = useI18n()
const { narrow } = useWorkspaceNavigation()
const { isDark, toggleTheme } = useAppTheme()
const terminalStore = useTerminalStore()
const previewStore = usePreviewStore()
const { enabled: agentEnabled } = storeToRefs(useAgentStore())
const { isLocal } = storeToRefs(useAccessStore())
const devicesOpen = ref(false)
const appInfo = useAppInfoStore()
</script>

<template>
  <q-drawer
    :no-swipe-open="narrow"
    :no-swipe-close="narrow"
    :no-swipe-backdrop="narrow"
    v-model="leftDrawerOpen"
    :breakpoint="NAV_BREAKPOINT"
    bordered
    :width="width"
    :dark="isDark"
    class="main-menu"
  >
    <div class="fit column no-wrap">
      <MenuHeader @close="leftDrawerOpen = false" />
      <q-separator />
      <q-list class="col scroll">
        <MenuItem
          exact
          :to="{ path: '/' }"
          :icon="mdiSwapHorizontal"
          :label="
            appInfo.repositoryAvailable ? t('nav.changes') : t('nav.files')
          "
        />
        <MenuItem
          :to="{ path: '/notes' }"
          :icon="mdiFileDocumentOutline"
          :label="t('notes.title')"
        />
        <WikiMenu />
        <MenuItem
          :to="{ path: '/tasks' }"
          :icon="mdiClipboardTextOutline"
          :label="t('tasks.title')"
        />
        <MenuItem
          :to="{ path: '/journal' }"
          :icon="mdiNotebookOutline"
          :label="t('journal.project.title')"
        />
        <MenuItem
          :to="{ path: '/artifacts' }"
          :icon="mdiArchiveOutline"
          :label="t('artifacts.title')"
        />
        <MenuItem
          v-if="appInfo.repositoryAvailable"
          :to="{ path: '/reviews' }"
          :icon="mdiCommentEditOutline"
          :label="t('nav.reviews')"
        />
        <MenuItem
          v-if="terminalStore.enabled"
          :icon="mdiConsoleLine"
          :label="t('terminal.title')"
          @click="terminalStore.show"
        />
        <MenuItem
          :icon="mdiEyeOutline"
          :label="t('windows.preview')"
          @click="previewStore.show"
        />
        <AgentTemplateMenu v-if="agentEnabled" />
        <MenuChats v-if="agentEnabled" />
      </q-list>

      <q-list bordered :dark="isDark">
        <MenuItem
          v-if="isLocal"
          :icon="mdiMonitorCellphone"
          :label="t('devices.menu')"
          @click="devicesOpen = true"
        />
        <MenuItem
          :icon="isDark ? mdiWhiteBalanceSunny : mdiWeatherNight"
          :label="isDark ? t('theme.switchToLight') : t('theme.switchToDark')"
          @click="toggleTheme"
        />
      </q-list>
    </div>
    <DevicesDialog v-if="devicesOpen" @close="devicesOpen = false" />
  </q-drawer>
</template>

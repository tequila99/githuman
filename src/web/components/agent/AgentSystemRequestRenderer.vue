<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  A2uiSurface,
  createA2uiSurfaceController,
  type A2uiActionPayload,
  type ProcessableMessagePayload
} from '@tequila99/a2ui-quasar'
import { SYSTEM_SURFACE_ID } from '@/utils/system-requests/surface'

// Match the density and elevation of the surrounding chat.
const CHAT_APPEARANCE = { size: 'sm', themed: true, flat: true } as const

const props = defineProps<{
  /** The surface is rebuilt only when the key changes. */
  requestKey: string
  messages: unknown[]
  /** False while an action runs: a second click must not send a second call. */
  actionsEnabled: boolean
  onAction: (payload: A2uiActionPayload) => Promise<void>
  onError: (message: string) => void
}>()
const { locale } = useI18n()

// No `onOpenUrl`: a system request never opens an address.
const controller = createA2uiSurfaceController({
  ...CHAT_APPEARANCE,
  locale: locale.value.startsWith('ru') ? 'ru' : 'en',
  formatLocale: navigator.language,
  onAction: payload => props.onAction(payload),
  onError: error => props.onError(error.message)
})
watch(
  () => props.requestKey,
  () => controller.applySnapshot(props.messages as ProcessableMessagePayload),
  { immediate: true, flush: 'sync' }
)
watch(
  () => props.actionsEnabled,
  enabled => controller.setActionsEnabled(enabled),
  { immediate: true, flush: 'sync' }
)
onBeforeUnmount(() => controller.dispose())
</script>
<template>
  <A2uiSurface :controller="controller" :surface-id="SYSTEM_SURFACE_ID" />
</template>

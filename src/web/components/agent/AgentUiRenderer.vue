<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { onBeforeUnmount, watch } from 'vue'
import {
  A2uiSurface,
  createA2uiSurfaceController,
  type A2uiActionPayload,
  type ProcessableMessagePayload
} from '@tequila99/a2ui-quasar'
import { uiUpdatePlan, type UiChatItem } from '@/utils/agent-chat'
import { isRecord } from '@/utils/guards'
// Match the density and elevation of the surrounding chat.
const CHAT_APPEARANCE = { size: 'sm', themed: true, flat: true } as const
const { locale } = useI18n()
const props = defineProps<{
  item: UiChatItem
  actionsEnabled: boolean
  actionsDisabledHint: string
  onAction: (payload: A2uiActionPayload, revision: number) => Promise<void>
  onOpenUrl: (url: string) => void
  onError: (message: string) => void
  onReset: () => void
}>()
let shown: UiChatItem | undefined
const controller = createA2uiSurfaceController({
  ...CHAT_APPEARANCE,
  locale: locale.value.startsWith('ru') ? 'ru' : 'en',
  formatLocale: navigator.language,
  onAction: payload =>
    props.onAction(payload, shown?.revision ?? props.item.revision),
  onOpenUrl: url => props.onOpenUrl(url),
  onError: error => props.onError(error.message)
})
watch(
  () => props.item,
  item => {
    const plan = uiUpdatePlan(shown, item)
    if (plan === 'ignore') return
    if (plan === 'snapshot') {
      props.onReset()
      const snapshot = item.snapshot
      if (!snapshot) return
      // Keep a non-object model as is; only a missing model becomes empty.
      const dataModel =
        snapshot.dataModel === undefined ? {} : snapshot.dataModel
      const messages = [
        {
          version: '1.0',
          createSurface: {
            surfaceId: item.surfaceId,
            ...snapshot,
            dataModel: isRecord(dataModel) ? dataModel : {}
          }
        },
        {
          version: '1.0',
          updateDataModel: {
            surfaceId: item.surfaceId,
            path: '/',
            value: dataModel
          }
        }
      ]
      // The server validated the snapshot against the same protocol version.
      controller.applySnapshot(messages as ProcessableMessagePayload)
    } else {
      // The server validated these messages before publishing the event.
      controller.applyMessages(item.messages as ProcessableMessagePayload)
    }
    shown = item
  },
  { immediate: true, flush: 'sync' }
)
watch(
  () => [props.actionsEnabled, props.actionsDisabledHint] as const,
  ([enabled, hint]) => controller.setActionsEnabled(enabled, hint),
  { immediate: true, flush: 'sync' }
)
onBeforeUnmount(() => controller.dispose())
</script>
<template>
  <A2uiSurface :controller="controller" :surface-id="item.surfaceId" />
</template>

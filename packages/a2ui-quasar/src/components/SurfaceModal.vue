<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  shallowRef,
  useTemplateRef,
  watch
} from 'vue'
import { QBtn, QCard, QCardActions, QCardSection } from 'quasar'
import { trapModalFocus } from '../modal.ts'
defineProps<{
  closeLabel: string
  flat?: boolean
  dense?: boolean
  compact?: boolean
}>()
const open = shallowRef(false)
// QDialog portals escape the surface; keep this modal and its focus scope local.
const layer = useTemplateRef<HTMLElement>('layer')
let release: (() => void) | undefined
watch(open, async value => {
  release?.()
  release = undefined
  if (value) {
    await nextTick()
    if (open.value && layer.value) {
      release = trapModalFocus(layer.value, () => {
        open.value = false
      })
    }
  }
})
onBeforeUnmount(() => release?.())
</script>
<template>
  <div @click="open = true"><slot name="trigger" /></div>
  <div
    v-if="open"
    ref="layer"
    class="a2ui-modal"
    role="dialog"
    aria-modal="true"
    tabindex="-1"
    :aria-label="closeLabel"
  >
    <QCard class="a2ui-modal__card" :flat="flat ?? false" bordered>
      <QCardActions align="right" class="a2ui-modal__actions">
        <QBtn
          :no-caps="compact ?? false"
          :outline="flat ?? false"
          :dense="dense ?? false"
          :label="closeLabel"
          @click="open = false"
        />
      </QCardActions>
      <QCardSection class="a2ui-modal__content"><slot /></QCardSection>
    </QCard>
  </div>
</template>
<style scoped>
.a2ui-modal {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: auto;
}
.a2ui-modal__card {
  min-height: 100%;
  background: var(--a2ui-background, white);
  border-color: var(--a2ui-border, #888);
}
.a2ui-modal__card:where(.q-dark) {
  background: var(--a2ui-background, var(--q-dark));
}
.a2ui-modal__actions,
.a2ui-modal__content {
  padding: var(--a2ui-modal-padding, 12px);
}
</style>

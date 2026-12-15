<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { effect, getValue } from '@a2ui/web_core/reactivity'
import type { ComponentNode } from '@a2ui/web_core/resolution'
import type { A2uiSurfaceController } from '../controller.ts'
import { collectRenderBudget } from '../render-budget.ts'
import { SURFACE_SIZES, surfaceClasses } from '../size.ts'
import SurfaceNode from './SurfaceNode.vue'
const props = defineProps<{
  controller: A2uiSurfaceController
  surfaceId: string
}>()
const root = shallowRef<ComponentNode>()
const allowed = shallowRef<ReadonlySet<string>>(new Set())
let stop: (() => void) | undefined
watch(
  () => [props.controller, props.surfaceId, props.controller.revision.value],
  () => {
    stop?.()
    const resolver = props.controller.resolver(props.surfaceId)
    stop = effect(() => {
      root.value = resolver ? getValue(resolver.rootNode) : undefined
      const budget = collectRenderBudget(root.value)
      if (
        allowed.value.size !== budget.allowed.size ||
        [...budget.allowed].some(id => !allowed.value.has(id))
      ) {
        allowed.value = budget.allowed
      }
      if (budget.exceeded) {
        props.controller.error(
          'RENDER_LIMIT',
          'Surface exceeds 200 rendered instances.'
        )
      }
    })
  },
  { immediate: true }
)
onBeforeUnmount(() => stop?.())
</script>
<template>
  <div
    class="a2ui-surface"
    :class="surfaceClasses(controller.options)"
    :style="SURFACE_SIZES[controller.options.size ?? 'md']"
    ><SurfaceNode
      v-if="root"
      :node="root"
      :controller="controller"
      :allowed="allowed"
  /></div>
</template>
<style scoped>
.a2ui-surface {
  position: relative;
  color: var(--a2ui-color, inherit);
}
.a2ui-surface--dense {
  --a2ui-gap: 4px;
  --a2ui-padding: 4px;
  --a2ui-modal-padding: 8px;
}
.a2ui-surface--dense :deep(.a2ui-text p:not(:last-child)) {
  margin-bottom: 4px;
}
.a2ui-surface:has(:deep(.a2ui-modal)) {
  min-height: var(--a2ui-modal-min-height, 280px);
}
.a2ui-surface :deep(.q-separator--vertical) {
  min-height: 1.5em;
}
.a2ui-surface :deep(.q-field__native) {
  font-size: var(--a2ui-field-size);
}
.a2ui-surface :deep(.q-field:not(.q-field--dense) .q-field__label),
.a2ui-surface--sm :deep(.q-field__label) {
  font-size: var(--a2ui-label-size);
}
.a2ui-surface :deep(.q-btn) {
  font-size: var(--a2ui-button-size);
}
.a2ui-surface--sm :deep(.a2ui-text :is(h1, h2, h3, h4, h5, h6)) {
  font-size: var(--a2ui-body-size);
  line-height: var(--a2ui-body-line);
  font-weight: 600;
  letter-spacing: normal;
}
.a2ui-surface--themed {
  --q-negative: var(--a2ui-error);
}
.a2ui-surface--themed :deep(.q-card),
.a2ui-surface--themed :deep(.q-tab-panels),
.a2ui-surface--themed :deep(.q-tab-panel),
.a2ui-surface--themed :deep(.a2ui-modal) {
  background: var(--a2ui-raised);
  color: var(--a2ui-color);
}
.a2ui-surface :deep(.a2ui-error) {
  color: var(--q-negative);
  font-size: var(--a2ui-caption-size);
  line-height: var(--a2ui-caption-line);
  white-space: pre-line;
}
.a2ui-surface--themed :deep(.a2ui-error),
.a2ui-surface--themed :deep(.q-field--error .q-field__messages) {
  color: var(--a2ui-error);
}
.a2ui-surface--themed :deep(.a2ui-text a[data-a2ui-href]) {
  color: var(--a2ui-link);
}
.a2ui-surface--themed :deep(.a2ui-text--caption) {
  color: var(--a2ui-muted);
}
</style>

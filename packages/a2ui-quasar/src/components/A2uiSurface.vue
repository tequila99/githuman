<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { effect, getValue } from '@a2ui/web_core/reactivity'
import type { ComponentNode } from '@a2ui/web_core/resolution'
import type { A2uiSurfaceController } from '../controller.ts'
import { collectRenderBudget } from '../render-budget.ts'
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
    :class="{ 'a2ui-surface--dense': controller.options.dense }"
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
  min-height: 120px;
  color: var(--a2ui-color, inherit);
}
.a2ui-surface--dense {
  --a2ui-gap: 4px;
  --a2ui-padding: 4px;
  --a2ui-modal-padding: 8px;
}
.a2ui-surface--dense :deep(p) {
  margin-bottom: 4px;
}
</style>

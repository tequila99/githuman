<script setup lang="ts">
import { computed } from 'vue'
import type { ComponentNode } from '@a2ui/web_core/resolution'
import type { A2uiSurfaceController } from '../controller.ts'
import { useNodeBindings } from '../composables/use-node-bindings.ts'
import SurfaceText from './SurfaceText.vue'
import SurfaceField from './SurfaceField.vue'
import SurfaceDateTime from './SurfaceDateTime.vue'
import SurfaceButton from './SurfaceButton.vue'
import SurfaceTabs from './SurfaceTabs.vue'
import SurfaceContainer from './SurfaceContainer.vue'
import SurfacePresentation from './SurfacePresentation.vue'
// Resolve only trusted implementations, never agent-provided component names.
const RENDERERS = new Map([
  ['Text', SurfaceText],
  ['TextField', SurfaceField],
  ['CheckBox', SurfaceField],
  ['ChoicePicker', SurfaceField],
  ['Slider', SurfaceField],
  ['DateTimeInput', SurfaceDateTime],
  ['Button', SurfaceButton],
  ['Tabs', SurfaceTabs],
  ['Row', SurfaceContainer],
  ['Column', SurfaceContainer],
  ['List', SurfaceContainer],
  ['Card', SurfaceContainer]
])
const props = defineProps<{
  node: ComponentNode
  controller: A2uiSurfaceController
  allowed: ReadonlySet<string>
}>()
const bindings = useNodeBindings(() => props.node)
const renderer = computed(
  () => RENDERERS.get(props.node.type) ?? SurfacePresentation
)
</script>
<template>
  <div
    v-if="allowed.has(node.id) && !node.isPlaceholder"
    class="a2ui-node"
    :class="{
      'a2ui-node--divider':
        node.type === 'Divider' && bindings.value('axis') === 'vertical'
    }"
    :style="{ flexGrow: Number(bindings.value('weight') ?? 0) }"
  >
    <component
      :is="renderer"
      :key="node.id"
      :node="node"
      :controller="controller"
      :allowed="allowed"
      :bindings="bindings"
    />
  </div>
</template>
<style scoped>
.a2ui-node {
  min-width: 0;
}
.a2ui-node--divider {
  display: flex;
  align-self: stretch;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { isComponentNode } from '@a2ui/web_core/resolution'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QCard } from 'quasar'
import SurfaceNode from './SurfaceNode.vue'
const props = defineProps<NodeRendererProps>()
const { value, child } = props.bindings

const children = computed(() => {
  const v = value('children')
  return Array.isArray(v) ? v.filter(isComponentNode) : []
})
const layout = computed(() => ({
  display: 'flex',
  flexDirection:
    props.node.type === 'Row' || value('direction') === 'horizontal'
      ? ('row' as const)
      : ('column' as const),
  justifyContent:
    value('justify') === 'start'
      ? 'flex-start'
      : value('justify') === 'end'
        ? 'flex-end'
        : String(value('justify') ?? '').replace(
            /[A-Z]/g,
            (c: string) => '-' + c.toLowerCase()
          ),
  alignItems:
    value('align') === 'start'
      ? 'flex-start'
      : value('align') === 'end'
        ? 'flex-end'
        : value('align'),
  gap: 'var(--a2ui-gap, var(--a2ui-default-gap))'
}))
</script>
<template>
  <div
    v-if="['Row', 'Column', 'List'].includes(node.type)"
    :style="layout"
    :class="{
      'a2ui-row': node.type === 'Row',
      'a2ui-list--horizontal':
        node.type === 'List' && value('direction') === 'horizontal'
    }"
  >
    <SurfaceNode
      v-for="item in children"
      :key="item.id"
      :node="item"
      :controller="controller"
      :allowed="allowed"
    />
  </div>
  <QCard
    :flat="controller.options.flat ?? false"
    :bordered="controller.options.flat ?? false"
    v-else-if="node.type === 'Card'"
    style="padding: var(--a2ui-padding, var(--a2ui-default-padding))"
    ><SurfaceNode
      v-if="child('child')"
      :node="child('child')!"
      :controller="controller"
      :allowed="allowed"
  /></QCard>
</template>
<style scoped>
.a2ui-row {
  flex-wrap: wrap;
}
.a2ui-list--horizontal {
  overflow-x: auto;
}
.a2ui-list--horizontal > .a2ui-node {
  flex-shrink: 0;
}
</style>

<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useForceGraph } from '@/composables/graph/use-force-graph'
import type { GraphNode, GraphLink, GraphLayout } from '@/types/graph'

const props = defineProps<{
  nodes: readonly GraphNode[]
  links: readonly GraphLink[]
  neighbors: Map<string, Set<string>>
  layout: GraphLayout | null
}>()
const emit = defineEmits<{
  select: [id: string]
  layout: [layout: GraphLayout]
  zoom: [scale: number]
}>()
const root = useTemplateRef<HTMLDivElement>('root')
const host = useTemplateRef<HTMLDivElement>('host')
const { resize, fit, zoomIn, zoomOut, zoomReset } = useForceGraph(
  root,
  host,
  props,
  {
    select: id => emit('select', id),
    layout: layout => emit('layout', layout),
    zoom: scale => emit('zoom', scale)
  }
)
defineExpose({ fit, zoomIn, zoomOut, zoomReset })
</script>

<template>
  <div ref="root" class="graph-canvas">
    <q-resize-observer @resize="resize" />
    <div ref="host" class="graph-canvas-host" />
  </div>
</template>

<style scoped>
.graph-canvas {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
.graph-canvas-host {
  width: 100%;
  height: 100%;
}
</style>

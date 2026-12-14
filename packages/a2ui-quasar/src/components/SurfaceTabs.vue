<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { ResolvedBinding, type ComponentNode } from '@a2ui/web_core/resolution'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QTabs, QTab, QTabPanels, QTabPanel } from 'quasar'
import SurfaceNode from './SurfaceNode.vue'
const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
const tab = shallowRef(0)
const tabs = computed(
  () =>
    (value('tabs') as {
      title: string | ResolvedBinding<string>
      child: ComponentNode
    }[]) ?? []
)
</script>
<template>
  <div v-if="node.type === 'Tabs'">
    <QTabs :dense="controller.options.dense ?? false" v-model="tab"
      ><QTab
        v-for="(item, index) in tabs"
        :key="index"
        :name="index"
        :label="
          item.title instanceof ResolvedBinding ? item.title.value : item.title
        "
    /></QTabs>
    <QTabPanels v-model="tab"
      ><QTabPanel
        style="padding: var(--a2ui-padding, 16px)"
        v-for="(item, index) in tabs"
        :key="index"
        :name="index"
        ><SurfaceNode
          :node="item.child"
          :controller="controller"
          :allowed="allowed" /></QTabPanel
    ></QTabPanels>
  </div>
</template>

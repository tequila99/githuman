<script setup lang="ts">
import { computed } from 'vue'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QBtn } from 'quasar'
import SurfaceNode from './SurfaceNode.vue'
const props = defineProps<NodeRendererProps>()
const { value, values, child } = props.bindings

const isEvent = computed(() => {
  void values.value
  const raw = props.node.context?.componentModel.properties.action
  return Boolean(raw && typeof raw === 'object' && 'event' in raw)
})
</script>
<template>
  <QBtn
    :dense="controller.options.dense ?? false"
    v-if="node.type === 'Button'"
    :flat="value('variant') === 'borderless'"
    :unelevated="controller.options.flat ?? false"
    :outline="
      Boolean(controller.options.flat) &&
      !['primary', 'borderless'].includes(value('variant'))
    "
    :color="value('variant') === 'primary' ? 'primary' : undefined"
    :disable="
      value('isValid') === false ||
      (isEvent && !controller.actionsEnabled.value)
    "
    :title="controller.actionsDisabledHint.value"
    @click="controller.activate(value('action'))"
  >
    <SurfaceNode
      v-if="child('child')"
      :node="child('child')!"
      :controller="controller"
      :allowed="allowed"
    />
  </QBtn>
</template>

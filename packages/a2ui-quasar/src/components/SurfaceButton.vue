<script setup lang="ts">
import { computed } from 'vue'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QBtn } from 'quasar'
import { visibleValidationMessages } from '../validation-message.ts'
import SurfaceNode from './SurfaceNode.vue'
const props = defineProps<NodeRendererProps>()
const { value, values, child } = props.bindings

const isEvent = computed(() => {
  void values.value
  const raw = props.node.context?.componentModel.properties.action
  return Boolean(raw && typeof raw === 'object' && 'event' in raw)
})
const disabledByHost = computed(
  () => isEvent.value && !props.controller.actionsEnabled.value
)
const disabled = computed(
  () => value('isValid') === false || disabledByHost.value
)
const error = computed(() =>
  value('isValid') === false
    ? visibleValidationMessages(props, true)[0]
    : undefined
)
</script>
<template>
  <div
    :class="{ 'a2ui-button--disabled': disabled }"
    :title="disabledByHost ? controller.actionsDisabledHint.value : undefined"
  >
    <QBtn
      :no-caps="controller.options.size === 'sm'"
      :dense="controller.dense"
      v-if="node.type === 'Button'"
      :flat="value('variant') === 'borderless'"
      :unelevated="controller.options.flat ?? false"
      :outline="
        Boolean(controller.options.flat) &&
        !['primary', 'borderless'].includes(value('variant'))
      "
      :color="value('variant') === 'primary' ? 'primary' : undefined"
      :disable="disabled"
      @click="controller.activate(value('action'))"
    >
      <SurfaceNode
        v-if="child('child')"
        :node="child('child')!"
        :controller="controller"
        :allowed="allowed"
      />
    </QBtn>
    <div v-if="error" class="a2ui-error" role="alert">{{ error }}</div>
  </div>
</template>
<style scoped>
.a2ui-button--disabled {
  cursor: not-allowed;
}
.a2ui-button--disabled :deep(.q-btn) {
  filter: grayscale(1);
  border: 1px dashed currentColor;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { ResolvedBinding } from '@a2ui/web_core/resolution'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QInput, QCheckbox, QOptionGroup, QSlider } from 'quasar'
const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
const { write } = props.bindings
const choiceOptions = computed(() =>
  (value('options') ?? []).map((o: any) => ({
    label: o.label instanceof ResolvedBinding ? o.label.value : o.label,
    value: o.value
  }))
)
const errors = computed(() =>
  ((value('validationErrors') as string[]) ?? []).join('\n')
)
</script>
<template>
  <QInput
    :dense="controller.options.dense ?? false"
    v-if="node.type === 'TextField'"
    :model-value="value('value')"
    :label="value('label')"
    :placeholder="value('placeholder')"
    :type="
      value('variant') === 'longText'
        ? 'textarea'
        : value('variant') === 'obscured'
          ? 'password'
          : value('variant') === 'number'
            ? 'number'
            : 'text'
    "
    :error="Boolean(errors)"
    :error-message="errors"
    @update:model-value="write(String($event ?? ''))"
  />
  <QCheckbox
    :dense="controller.options.dense ?? false"
    v-else-if="node.type === 'CheckBox'"
    :model-value="value('value')"
    :label="value('label')"
    @update:model-value="write"
  />
  <div v-else-if="node.type === 'ChoicePicker'">
    <div>{{ value('label') }}</div>
    <QOptionGroup
      :dense="controller.options.dense ?? false"
      :model-value="
        value('variant') === 'multipleSelection'
          ? value('value')
          : value('value')?.[0]
      "
      :options="choiceOptions"
      :type="value('variant') === 'multipleSelection' ? 'checkbox' : 'radio'"
      @update:model-value="write(Array.isArray($event) ? $event : [$event])"
    />
    <div v-if="errors" role="alert">{{ errors }}</div>
  </div>
  <QSlider
    :dense="controller.options.dense ?? false"
    v-else-if="node.type === 'Slider'"
    :model-value="value('value')"
    :min="value('min') ?? 0"
    :max="value('max')"
    :step="
      value('steps') ? (value('max') - (value('min') ?? 0)) / value('steps') : 0
    "
    :aria-label="value('label')"
    @update:model-value="write"
  />
  <div
    v-if="errors && ['CheckBox', 'Slider'].includes(node.type)"
    role="alert"
    >{{ errors }}</div
  >
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'
import { ResolvedBinding } from '@a2ui/web_core/resolution'
import type { NodeRendererProps } from '../node-renderer.ts'
import { visibleValidationMessages } from '../validation-message.ts'
import { QInput, QCheckbox, QOptionGroup, QSlider } from 'quasar'
const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
const errorId = useId()
function write(next: unknown) {
  props.controller.touch(props.node)
  props.bindings.write(next)
}
const choiceOptions = computed(() =>
  (value('options') ?? []).map((o: any) => ({
    label: o.label instanceof ResolvedBinding ? o.label.value : o.label,
    value: o.value
  }))
)
const errors = computed(() => visibleValidationMessages(props).join('\n'))
</script>
<template>
  <QInput
    hide-bottom-space
    :dense="controller.dense"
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
    @focusout="controller.touch(node)"
    :error="Boolean(errors)"
    :error-message="errors"
    @update:model-value="write(String($event ?? ''))"
  />
  <QCheckbox
    :aria-describedby="errors ? errorId : undefined"
    :dense="controller.dense"
    v-else-if="node.type === 'CheckBox'"
    :model-value="value('value')"
    :label="value('label')"
    @update:model-value="write"
  />
  <div v-else-if="node.type === 'ChoicePicker'">
    <div>{{ value('label') }}</div>
    <QOptionGroup
      :aria-describedby="errors ? errorId : undefined"
      :dense="controller.dense"
      :model-value="
        value('variant') === 'multipleSelection'
          ? value('value')
          : value('value')?.[0]
      "
      :options="choiceOptions"
      :type="value('variant') === 'multipleSelection' ? 'checkbox' : 'radio'"
      @update:model-value="write(Array.isArray($event) ? $event : [$event])"
    />
  </div>
  <QSlider
    :aria-describedby="errors ? errorId : undefined"
    :dense="controller.dense"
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
    v-if="errors && node.type !== 'TextField'"
    :id="errorId"
    class="a2ui-error"
    role="alert"
    >{{ errors }}</div
  >
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { QInput } from 'quasar'
import type { NodeRendererProps } from '../node-renderer.ts'
import {
  dateFieldType,
  isDateInRange,
  normalizeDateValue
} from '../date-policy.ts'
import { visibleValidationMessages } from '../validation-message.ts'

const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
const type = computed(() =>
  dateFieldType(value('enableDate'), value('enableTime'))
)
const min = computed(() => normalizeDateValue(value('min'), type.value, 'min'))
const max = computed(() => normalizeDateValue(value('max'), type.value, 'max'))
const errors = computed(() => visibleValidationMessages(props).join('\n'))

function write(raw: string | number | null) {
  props.controller.touch(props.node)
  const next = normalizeDateValue(String(raw ?? ''), type.value)
  if (!isDateInRange(next, min.value, max.value)) {
    props.controller.error('DATE_RANGE', 'Date is outside the allowed range.')
    return
  }
  props.bindings.write(next)
}
</script>
<template>
  <QInput
    hide-bottom-space
    stack-label
    :dense="controller.dense"
    :type="type"
    :model-value="normalizeDateValue(value('value'), type)"
    :min="min || undefined"
    :max="max || undefined"
    :label="value('label')"
    :error="Boolean(errors)"
    :error-message="errors"
    @focusout="controller.touch(node)"
    @update:model-value="write"
  />
</template>

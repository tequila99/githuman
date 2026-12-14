<script setup lang="ts">
import { computed } from 'vue'

import type { NodeRendererProps } from '../node-renderer.ts'
import { QInput, QDate, QTime } from 'quasar'
import { isDateInRange } from '../date-policy.ts'
const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
function write(v: unknown) {
  if (props.node.type === 'DateTimeInput' && typeof v === 'string') {
    const min = value('min')
    const max = value('max')
    if (!isDateInRange(v, min, max)) {
      props.controller.error('DATE_RANGE', 'Date is outside the allowed range.')
      return
    }
  }
  props.bindings.write(v)
}
function writeDate(date: string | null) {
  if (date === null) return
  const old = String(value('value') ?? '')
  write(
    value('enableTime') ? date + 'T' + (old.split('T')[1] ?? '00:00') : date
  )
}
function writeTime(time: string | null) {
  if (time === null) return
  const old = String(value('value') ?? '')
  write(
    value('enableDate')
      ? (old.split('T')[0] || new Date().toISOString().slice(0, 10)) +
          'T' +
          time
      : time
  )
}
const errors = computed(() =>
  ((value('validationErrors') as string[]) ?? []).join('\n')
)
</script>
<template>
  <div v-if="node.type === 'DateTimeInput'">
    <QInput
      :dense="controller.options.dense ?? false"
      :model-value="value('value')"
      :label="value('label')"
      :error="Boolean(errors)"
      :error-message="errors"
      @update:model-value="write"
    />
    <QDate
      :flat="controller.options.flat ?? false"
      :bordered="controller.options.flat ?? false"
      v-if="value('enableDate')"
      :model-value="String(value('value') ?? '').slice(0, 10)"
      mask="YYYY-MM-DD"
      @update:model-value="writeDate"
    />
    <QTime
      :flat="controller.options.flat ?? false"
      :bordered="controller.options.flat ?? false"
      v-if="value('enableTime')"
      :model-value="
        String(value('value') ?? '')
          .split('T')
          .at(-1)
      "
      mask="HH:mm"
      @update:model-value="writeTime"
    />
  </div>
</template>

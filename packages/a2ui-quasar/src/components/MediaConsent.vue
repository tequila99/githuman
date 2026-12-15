<script setup lang="ts">
import { QBtn } from 'quasar'
defineProps<{
  compact?: boolean
  flat?: boolean
  dense?: boolean
  domain: string
  label: string
}>()
defineEmits<{ allow: [] }>()
</script>
<template>
  <div class="a2ui-media--blocked"
    >{{ domain }}
    <QBtn
      :no-caps="compact"
      :outline="flat"
      :dense="dense"
      :label="label"
      @click="$emit('allow')"
  /></div>
</template>
<style scoped>
.a2ui-media--blocked {
  color: var(--a2ui-muted);
  display: flex;
  align-items: center;
  gap: var(--a2ui-gap, 4px);
}
</style>

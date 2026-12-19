<script setup lang="ts">
import CloseButton from '@/components/buttons/CloseButton.vue'

// `manual` leaves the close to the parent: the button emits `close` and does
// not hide the dialog itself. Use it when the parent must confirm first.
defineProps<{
  title: string
  closeLabel: string
  disableClose?: boolean
  manual?: boolean
}>()
defineEmits<{ close: [] }>()
</script>

<template>
  <q-card-section class="row items-center no-wrap dialog-header">
    <div class="text-h6 col">{{ title }}</div>
    <CloseButton
      v-close-popup="!disableClose && !manual"
      :label="closeLabel"
      :disable="disableClose"
      @click="$emit('close')"
    />
  </q-card-section>
</template>

<style scoped>
.dialog-header {
  gap: 16px;
}
</style>

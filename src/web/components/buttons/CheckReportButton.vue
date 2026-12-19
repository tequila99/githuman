<script setup lang="ts">
import { mdiClipboardTextClockOutline } from '@mdi/js'
import IconButton from './IconButton.vue'

defineProps<{ tooltip: string }>()
</script>
<template>
  <IconButton :icon="mdiClipboardTextClockOutline" :tooltip="tooltip" />
</template>

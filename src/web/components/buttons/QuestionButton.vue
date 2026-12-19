<script setup lang="ts">
import { mdiHelpCircleOutline } from '@mdi/js'
import IconButton from './IconButton.vue'

defineProps<{ tooltip: string }>()
</script>
<template>
  <IconButton :icon="mdiHelpCircleOutline" :tooltip="tooltip" />
</template>

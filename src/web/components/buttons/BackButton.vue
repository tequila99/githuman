<script setup lang="ts">
import { mdiArrowLeft } from '@mdi/js'
import IconButton from './IconButton.vue'

defineProps<{ tooltip: string }>()
</script>
<template>
  <IconButton :icon="mdiArrowLeft" :tooltip="tooltip" />
</template>

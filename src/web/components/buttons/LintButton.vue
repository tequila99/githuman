<script setup lang="ts">
import { mdiWrenchOutline } from '@mdi/js'
import IconButton from './IconButton.vue'

defineProps<{ tooltip: string }>()
</script>
<template>
  <IconButton :icon="mdiWrenchOutline" :tooltip="tooltip" />
</template>

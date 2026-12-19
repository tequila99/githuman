<script setup lang="ts">
import { mdiStethoscope } from '@mdi/js'
import IconButton from './IconButton.vue'

defineProps<{ tooltip: string }>()
</script>
<template>
  <IconButton :icon="mdiStethoscope" :tooltip="tooltip" />
</template>

<script setup lang="ts">
defineProps<{ entries: readonly { kind: string; text: string }[] }>()
</script>

<template>
  <div v-if="entries.length" class="wiki-transcript text-caption">
    <div v-for="(entry, index) in entries" :key="index">
      <span class="text-grey-6">{{ entry.kind }}</span>
      {{ entry.text }}
    </div>
  </div>
</template>

<style scoped>
.wiki-transcript {
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
}
</style>

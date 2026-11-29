<script setup lang="ts">
import NotesWriterLockDialog from '@/components/notes/NotesWriterLockDialog.vue'
import SharedTooltip from '@/components/SharedTooltip.vue'
</script>

<template>
  <router-view />
  <SharedTooltip />
  <NotesWriterLockDialog />
</template>

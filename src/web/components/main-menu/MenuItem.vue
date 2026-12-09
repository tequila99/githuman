<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

// The parent adds click handlers and route flags through attributes.
defineProps<{ icon: string; label: string; to?: RouteLocationRaw }>()
</script>

<template>
  <q-item v-ripple clickable :to="to">
    <q-item-section avatar>
      <q-icon class="app-icon-neutral" :name="icon" />
    </q-item-section>
    <q-item-section>{{ label }}</q-item-section>
  </q-item>
</template>

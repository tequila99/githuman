<script setup lang="ts">
defineProps<{
  state: 'working' | 'attention' | 'idle' | 'closed'
  label: string
}>()
</script>

<template>
  <span class="agent-dot" :aria-label="label" role="img">
    <q-spinner-dots v-if="state === 'working'" color="primary" size="14px" />
    <span v-else class="agent-dot__mark" :class="`agent-dot__mark--${state}`" />
  </span>
</template>

<style scoped>
.agent-dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
}
.agent-dot__mark {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--q-positive);
  opacity: 0.55;
}
.agent-dot__mark--attention {
  background: var(--q-warning);
  opacity: 1;
}
.agent-dot__mark--closed {
  background: var(--q-negative);
  opacity: 1;
}
</style>

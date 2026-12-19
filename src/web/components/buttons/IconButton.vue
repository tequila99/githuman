<script setup lang="ts">
import { TOOLTIP_DELAY_MS } from '@/utils/tooltip'

// `pressed` turns the button into a toggle: it sets the highlight and aria-pressed.
// Leave it undefined for a plain action button.
defineProps<{ icon: string; tooltip: string; pressed?: boolean }>()
</script>

<template>
  <q-btn
    flat
    dense
    round
    class="app-icon-control"
    :icon="icon"
    :color="pressed ? 'primary' : undefined"
    :aria-label="tooltip"
    :aria-pressed="pressed"
  >
    <q-tooltip :delay="TOOLTIP_DELAY_MS">{{ tooltip }}</q-tooltip>
    <slot />
  </q-btn>
</template>

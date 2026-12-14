<script setup lang="ts">
import { computed } from 'vue'

import type { NodeRendererProps } from '../node-renderer.ts'
import { createTextSanitizer } from '../sanitize.ts'
const props = defineProps<NodeRendererProps>()
const { value } = props.bindings
const sanitize =
  typeof window === 'undefined' ? () => '' : createTextSanitizer(window)
const html = computed(() => sanitize(String(value('text') ?? '')))
function link(event: MouseEvent | KeyboardEvent) {
  const anchor = (event.target as Element).closest('a')
  if (anchor) {
    event.preventDefault()
    event.stopPropagation()
    props.controller.openLink(anchor.getAttribute('data-a2ui-href'))
  }
}
</script>
<template>
  <div
    v-if="node.type === 'Text'"
    :class="value('variant') === 'caption' ? 'text-caption' : 'text-body1'"
    @click="link"
    @keydown.enter="link"
    @keydown.space.prevent="link"
    v-html="html"
  />
</template>

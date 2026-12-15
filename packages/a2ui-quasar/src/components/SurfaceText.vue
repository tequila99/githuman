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
    class="a2ui-text"
    :class="{ 'a2ui-text--caption': value('variant') === 'caption' }"
    @click="link"
    @keydown.enter="link"
    @keydown.space.prevent="link"
    v-html="html"
  />
</template>
<style scoped>
.a2ui-text {
  font-size: var(--a2ui-body-size);
  line-height: var(--a2ui-body-line);
  letter-spacing: 0.03125em;
  overflow-wrap: anywhere;
}
.a2ui-text--caption {
  font-size: var(--a2ui-caption-size);
  line-height: var(--a2ui-caption-line);
  letter-spacing: 0.03333em;
}
.a2ui-text :deep(:first-child) {
  margin-block-start: 0;
}
.a2ui-text :deep(:last-child) {
  margin-block-end: 0;
}
.a2ui-text :deep(a[data-a2ui-href]) {
  color: var(--q-primary);
  cursor: pointer;
  text-decoration: underline;
}
.a2ui-text :deep(a[data-a2ui-href]:hover) {
  text-decoration-thickness: 2px;
}
.a2ui-text :deep(a[data-a2ui-href]:focus-visible) {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>

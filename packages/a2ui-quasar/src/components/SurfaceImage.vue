<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { QBtn, QImg } from 'quasar'
import type { QImgProps } from 'quasar'
import { classifyImage } from '../media-policy.ts'
const props = defineProps<{
  flat?: boolean
  dense?: boolean
  url: unknown
  description?: string
  fit?: string
  allowExternal?: boolean
  showLabel: string
}>()
const imageFit = computed<QImgProps['fit']>(() => {
  switch (props.fit) {
    case 'contain':
    case 'cover':
    case 'fill':
    case 'none':
      return props.fit
    case 'scaleDown':
      return 'scale-down'
    default:
      return 'fill'
  }
})
const consent = shallowRef(false)
watch(
  () => props.url,
  () => {
    consent.value = false
  },
  { flush: 'sync' }
)
const image = computed(() => classifyImage(props.url))
const visible = computed(
  () =>
    image.value &&
    (image.value.kind === 'inline' || props.allowExternal || consent.value)
)
</script>
<template>
  <QImg
    v-if="visible && image"
    :key="image.url"
    :src="image.url"
    :alt="description ?? ''"
    :fit="imageFit"
    loading="lazy"
    referrerpolicy="no-referrer"
    class="a2ui-image"
  />
  <div v-else-if="image"
    >{{ image.domain }}
    <QBtn
      :outline="flat ?? false"
      :dense="dense ?? false"
      :label="showLabel"
      @click="consent = true"
  /></div>
</template>
<style scoped>
.a2ui-image {
  max-width: 100%;
}
</style>

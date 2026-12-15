<script setup lang="ts">
import { computed } from 'vue'
import { classifyImage, classifyVideo } from '../media-policy.ts'
import { useMediaConsent } from '../composables/use-media-consent.ts'
import MediaConsent from './MediaConsent.vue'
const props = defineProps<{
  compact?: boolean
  flat?: boolean
  dense?: boolean
  url: unknown
  posterUrl?: unknown
  allowExternal?: boolean
  loadLabel: string
}>()

const { shown, blockedDomain, allow } = useMediaConsent(
  () => props.url,
  classifyVideo,
  () => props.allowExternal
)
// The poster follows the image policy; a blocked poster is simply dropped.
const poster = computed(() => {
  const image = classifyImage(props.posterUrl)
  if (!image) return undefined
  return image.kind === 'inline' || props.allowExternal ? image.url : undefined
})
</script>
<template>
  <MediaConsent
    v-if="blockedDomain"
    :compact="compact"
    :flat="flat"
    :dense="dense"
    :domain="blockedDomain"
    :label="loadLabel"
    @allow="allow"
  />
  <!-- Native controls keep keyboard access and platform behavior intact. -->
  <video
    v-else-if="shown"
    class="a2ui-video"
    :src="shown.url"
    :poster="poster"
    controls
    preload="metadata"
  />
</template>
<style scoped>
.a2ui-video {
  width: 100%;
  max-width: var(--a2ui-image-large, 640px);
  border-radius: 4px;
  background: var(--a2ui-raised, #000);
}
</style>

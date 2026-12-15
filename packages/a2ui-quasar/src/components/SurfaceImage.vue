<script setup lang="ts">
import { computed } from 'vue'
import { QImg } from 'quasar'
import type { QImgProps } from 'quasar'
import { classifyImage } from '../media-policy.ts'
import { useMediaConsent } from '../composables/use-media-consent.ts'
import MediaConsent from './MediaConsent.vue'
const props = defineProps<{
  compact?: boolean
  flat?: boolean
  dense?: boolean
  url: unknown
  description?: string
  variant?: string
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
const { shown, blockedDomain, allow } = useMediaConsent(
  () => props.url,
  classifyImage,
  () => props.allowExternal
)
</script>
<template>
  <QImg
    v-if="shown"
    :key="shown.url"
    :src="shown.url"
    :alt="description ?? ''"
    :fit="imageFit"
    loading="lazy"
    referrerpolicy="no-referrer"
    class="a2ui-image"
    :data-variant="variant"
    :ratio="
      variant === 'header'
        ? 3
        : ['icon', 'avatar'].includes(variant ?? '')
          ? 1
          : undefined
    "
  />
  <MediaConsent
    v-else-if="blockedDomain"
    :compact="compact"
    :flat="flat"
    :dense="dense"
    :domain="blockedDomain"
    :label="showLabel"
    @allow="allow"
  />
</template>
<style scoped>
.a2ui-image {
  width: var(--a2ui-image-medium);
  max-width: 100%;
}
.a2ui-image[data-variant='icon'] {
  width: var(--a2ui-image-icon);
}
.a2ui-image[data-variant='avatar'] {
  width: var(--a2ui-image-avatar);
  border-radius: 50%;
}
.a2ui-image[data-variant='smallFeature'] {
  width: var(--a2ui-image-small);
}
.a2ui-image[data-variant='largeFeature'] {
  width: var(--a2ui-image-large);
}
.a2ui-image[data-variant='header'] {
  width: 100%;
}
</style>

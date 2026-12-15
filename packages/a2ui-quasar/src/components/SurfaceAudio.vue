<script setup lang="ts">
import { QBtn, QCircularProgress, QSlider } from 'quasar'
import { mdiPause, mdiPlayOutline, mdiVolumeHigh, mdiVolumeOff } from '@mdi/js'
import type { A2uiLabels } from '../i18n.ts'
import { classifyAudio } from '../media-policy.ts'
import { formatTime } from '../media-time.ts'
import { useAudioTransport } from '../composables/use-audio-transport.ts'
import { useMediaConsent } from '../composables/use-media-consent.ts'
import MediaConsent from './MediaConsent.vue'
const props = defineProps<{
  compact?: boolean
  flat?: boolean
  dense?: boolean
  url: unknown
  description?: string
  allowExternal?: boolean
  labels: A2uiLabels
}>()
const { shown, blockedDomain, allow } = useMediaConsent(
  () => props.url,
  classifyAudio,
  () => props.allowExternal
)
const transport = useAudioTransport(() => props.url)
const { element, playing, currentTime, duration, rate } = transport
const { progress, seekValue, effectiveVolume } = transport
</script>
<template>
  <MediaConsent
    v-if="blockedDomain"
    :compact="compact"
    :flat="flat"
    :dense="dense"
    :domain="blockedDomain"
    :label="labels.load"
    @allow="allow"
  />
  <div v-else-if="shown" class="a2ui-audio">
    <QCircularProgress
      :value="progress"
      show-value
      size="var(--a2ui-audio-ring, 48px)"
      :thickness="0.15"
      font-size="0"
      class="a2ui-audio__toggle"
    >
      <QBtn
        round
        :dense="dense"
        :flat="flat"
        :aria-label="playing ? labels.pause : labels.play"
        :icon="playing ? mdiPause : mdiPlayOutline"
        @click="transport.toggle"
      />
    </QCircularProgress>
    <div class="a2ui-audio__main">
      <div v-if="description" class="a2ui-caption">{{ description }}</div>
      <div class="a2ui-audio__time">
        <span>{{ formatTime(currentTime) }}</span>
        <QSlider
          :dense="dense"
          :max="duration"
          :step="0.1"
          :disable="duration === 0"
          :model-value="seekValue"
          :aria-label="labels.seek"
          @update:model-value="transport.seek"
          @change="transport.commitSeek"
        />
        <span>{{ formatTime(duration) }}</span>
      </div>
      <div class="a2ui-audio__controls">
        <QBtn
          :no-caps="compact"
          :dense="dense"
          :flat="flat"
          :title="labels.speed"
          :aria-label="labels.speed"
          :label="`${rate}×`"
          @click="transport.cycleRate"
        />
        <QBtn
          round
          :dense="dense"
          :flat="flat"
          :aria-label="labels.mute"
          :icon="effectiveVolume === 0 ? mdiVolumeOff : mdiVolumeHigh"
          @click="transport.toggleMute"
        />
        <QSlider
          class="a2ui-audio__volume"
          :dense="dense"
          :max="1"
          :step="0.05"
          :model-value="effectiveVolume"
          :aria-label="labels.volume"
          @update:model-value="transport.setVolume"
        />
      </div>
    </div>
    <!-- Kept outside the visible layout; the custom controls drive it. -->
    <audio
      ref="element"
      :src="shown.url"
      preload="metadata"
      v-on="transport.events"
    />
  </div>
</template>
<style scoped>
.a2ui-audio,
.a2ui-audio__time,
.a2ui-audio__controls {
  display: flex;
  align-items: center;
  gap: var(--a2ui-gap, 4px);
}
.a2ui-audio {
  width: 100%;
  min-width: 0;
}
/* Quasar palette classes lose to this selector; the surface palette wins. */
.a2ui-audio__toggle,
.a2ui-audio :deep(.q-slider) {
  color: var(--a2ui-color);
}
.a2ui-audio__main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}
.a2ui-audio__time {
  color: var(--a2ui-muted);
  font-size: var(--a2ui-caption-size);
  line-height: var(--a2ui-caption-line);
}
.a2ui-audio__time :deep(.q-slider) {
  flex: 1;
}
.a2ui-audio__toggle,
.a2ui-audio__volume {
  flex: none;
}
.a2ui-audio__volume {
  width: 72px;
}
</style>

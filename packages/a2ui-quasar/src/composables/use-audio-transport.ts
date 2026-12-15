import { computed, readonly, shallowRef, watch } from 'vue'
import { nextPlaybackRate } from '../media-time.ts'
// Start below full volume, so that the first play is not too loud.
const DEFAULT_VOLUME = 0.8
// The caller binds the returned element with ref="element" on <audio>.
export function useAudioTransport(getUrl: () => unknown) {
  const element = shallowRef<HTMLAudioElement | null>(null)
  const playing = shallowRef(false)
  const currentTime = shallowRef(0)
  const duration = shallowRef(0)
  const volume = shallowRef(DEFAULT_VOLUME)
  const muted = shallowRef(false)
  const rate = shallowRef(1)
  const seeking = shallowRef<number | null>(null)
  // Volume, mute and rate stay for the next source; position does not.
  watch(getUrl, () => {
    playing.value = false
    currentTime.value = 0
    duration.value = 0
    seeking.value = null
  })
  const progress = computed(() =>
    duration.value > 0
      ? Math.min(100, (currentTime.value / duration.value) * 100)
      : 0
  )
  const seekValue = computed(() => seeking.value ?? currentTime.value)
  const effectiveVolume = computed(() => (muted.value ? 0 : volume.value))
  function toggle() {
    const el = element.value
    if (!el) return
    if (el.paused) {
      // The browser can refuse to play; the pause event does not come then.
      el.play().catch(() => {
        playing.value = false
      })
    } else {
      el.pause()
    }
  }
  function seek(value: unknown) {
    seeking.value = typeof value === 'number' ? value : null
  }
  function commitSeek() {
    const el = element.value
    if (el && seeking.value !== null) el.currentTime = seeking.value
    seeking.value = null
  }
  function setVolume(value: unknown) {
    if (typeof value !== 'number') return
    volume.value = value
    muted.value = value === 0
    const el = element.value
    if (!el) return
    el.volume = value
    el.muted = muted.value
  }
  function toggleMute() {
    muted.value = !muted.value
    if (element.value) element.value.muted = muted.value
  }
  function cycleRate() {
    rate.value = nextPlaybackRate(rate.value)
    if (element.value) element.value.playbackRate = rate.value
  }
  function onLoadedMetadata() {
    const el = element.value
    if (!el) return
    // Live streams report Infinity; keep the slider disabled in that case.
    duration.value = Number.isFinite(el.duration) ? el.duration : 0
    el.volume = volume.value
    el.muted = muted.value
    el.playbackRate = rate.value
  }
  // Listeners for the media element; bind them with v-on.
  const events = {
    loadedmetadata: onLoadedMetadata,
    timeupdate: () => {
      currentTime.value = element.value?.currentTime ?? 0
    },
    play: () => {
      playing.value = true
    },
    pause: () => {
      playing.value = false
    },
    ended: () => {
      playing.value = false
    }
  }
  return {
    element,
    playing: readonly(playing),
    currentTime: readonly(currentTime),
    duration: readonly(duration),
    rate: readonly(rate),
    progress,
    seekValue,
    effectiveVolume,
    toggle,
    seek,
    commitSeek,
    setVolume,
    toggleMute,
    cycleRate,
    events
  }
}

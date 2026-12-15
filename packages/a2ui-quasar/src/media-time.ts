// Cycle through common rates; agents do not control this list.
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
  const whole = Math.floor(seconds)
  const minutes = Math.floor(whole / 60)
  return `${minutes}:${String(whole % 60).padStart(2, '0')}`
}

// A rate outside the list continues from the nearest lower rate.
export function nextPlaybackRate(rate: number) {
  const index = PLAYBACK_RATES.indexOf(
    PLAYBACK_RATES.findLast(r => r <= rate) ?? 1
  )
  return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length] ?? 1
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, shallowRef } from 'vue'
import { classifyAudio } from '../src/media-policy.ts'
import { formatTime, nextPlaybackRate } from '../src/media-time.ts'
import { useMediaConsent } from '../src/composables/use-media-consent.ts'
import { useAudioTransport } from '../src/composables/use-audio-transport.ts'

function fakeAudio(overrides: Partial<HTMLAudioElement> = {}) {
  const audio = {
    paused: true,
    duration: 120,
    currentTime: 0,
    volume: 1,
    muted: false,
    playbackRate: 1,
    play: () => Promise.resolve(),
    pause: () => {},
    ...overrides
  }
  return audio as unknown as HTMLAudioElement
}

test('time formatting and rate cycling', () => {
  assert.equal(formatTime(0), '0:00')
  assert.equal(formatTime(65.9), '1:05')
  assert.equal(formatTime(Infinity), '0:00')
  assert.equal(formatTime(-3), '0:00')
  assert.equal(nextPlaybackRate(1), 1.25)
  assert.equal(nextPlaybackRate(2), 0.75)
  assert.equal(nextPlaybackRate(1.1), 1.25)
  assert.equal(nextPlaybackRate(0.5), 1.25)
})

test('media consent hides external sources until allowed', () => {
  const url = shallowRef<unknown>('https://example.com/a.mp3')
  const allowExternal = shallowRef(false)
  const scope = effectScope()
  const consent = scope.run(() =>
    useMediaConsent(
      () => url.value,
      classifyAudio,
      () => allowExternal.value
    )
  )!
  // A function call does not narrow the type after an assertion.
  const shownUrl = () => consent.shown.value?.url ?? null
  assert.equal(shownUrl(), null)
  assert.equal(consent.blockedDomain.value, 'example.com')
  consent.allow()
  assert.equal(shownUrl(), 'https://example.com/a.mp3')
  assert.equal(consent.blockedDomain.value, '')
  // A new source asks for consent again.
  url.value = 'https://example.org/b.mp3'
  assert.equal(shownUrl(), null)
  assert.equal(consent.blockedDomain.value, 'example.org')
  allowExternal.value = true
  assert.equal(shownUrl(), 'https://example.org/b.mp3')
  const wav = 'data:audio/wav;base64,' + 'A'.repeat(32)
  allowExternal.value = false
  url.value = wav
  assert.equal(shownUrl(), wav)
  url.value = 'javascript:alert(1)'
  assert.equal(shownUrl(), null)
  assert.equal(consent.blockedDomain.value, '')
  scope.stop()
})

test('audio transport drives the element and resets on a new source', async () => {
  const url = shallowRef('https://example.com/a.mp3')
  const scope = effectScope()
  const transport = scope.run(() => useAudioTransport(() => url.value))!
  const audio = fakeAudio()
  transport.element.value = audio
  transport.events.loadedmetadata()
  assert.equal(transport.duration.value, 120)
  assert.equal(audio.volume, 0.8)
  audio.currentTime = 30
  transport.events.timeupdate()
  assert.equal(transport.progress.value, 25)
  transport.seek(60)
  assert.equal(transport.seekValue.value, 60)
  transport.commitSeek()
  assert.equal(audio.currentTime, 60)
  assert.equal(transport.seekValue.value, 30)
  transport.setVolume(0.5)
  assert.equal(audio.volume, 0.5)
  assert.equal(transport.effectiveVolume.value, 0.5)
  transport.setVolume(0)
  assert.equal(audio.muted, true)
  transport.toggleMute()
  assert.equal(audio.muted, false)
  transport.cycleRate()
  assert.equal(audio.playbackRate, 1.25)
  transport.events.play()
  assert.equal(transport.playing.value, true)
  url.value = 'https://example.com/b.mp3'
  await nextTick()
  assert.equal(transport.playing.value, false)
  assert.equal(transport.currentTime.value, 0)
  assert.equal(transport.duration.value, 0)
  assert.equal(transport.rate.value, 1.25)
  scope.stop()
})

test('a refused play leaves the transport paused', async () => {
  const scope = effectScope()
  const transport = scope.run(() => useAudioTransport(() => 'x'))!
  transport.element.value = fakeAudio({
    play: () => Promise.reject(new Error('NotAllowedError'))
  })
  transport.events.play()
  transport.toggle()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(transport.playing.value, false)
  scope.stop()
})

test('live streams keep the duration at zero', () => {
  const scope = effectScope()
  const transport = scope.run(() => useAudioTransport(() => 'x'))!
  transport.element.value = fakeAudio({ duration: Infinity })
  transport.events.loadedmetadata()
  assert.equal(transport.duration.value, 0)
  assert.equal(transport.progress.value, 0)
  scope.stop()
})

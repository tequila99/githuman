import type {
  AgentLimitProbe,
  AgentLimitReading
} from '../../adapters/agents/limits/probe.ts'
import type { AgentLimits } from '../../../shared/agent-limits/types.ts'
import type { AgentPreset } from '../../../shared/agents/types.ts'
import { toIsoString } from '../../../shared/utils/date.ts'

// Limits also change outside this application, so they are read again on a schedule.
export const LIMITS_INTERVAL_MS = 5 * 60_000
// Shortest time between two checks of one agent, for example after short turns.
export const LIMITS_MIN_INTERVAL_MS = 60_000
// A chat that is reopened within this time keeps the known limits.
export const LIMITS_STOP_DELAY_MS = 60_000

/** Periodic check of one preset. It lives while the preset has open sessions. */
interface LimitsMonitor {
  preset: AgentPreset
  probe: AgentLimitProbe
  sessions: Set<string>
  value: AgentLimits
  controller: AbortController
  running: boolean
  /** A turn ended during the check: its result can be out of date. */
  repeat: boolean
  startedAt: number
  /** The only planned check. */
  next: { at: number; timer: NodeJS.Timeout } | undefined
  stop: NodeJS.Timeout | undefined
}

/**
 * Subscription limits of the agents with open sessions (ADR 0123). Each preset
 * has at most one monitor, one running check and one planned check.
 */
export class AgentLimitsService {
  readonly #probes: Readonly<Record<string, AgentLimitProbe>>
  readonly #onChange: () => void
  readonly #monitors = new Map<string, LimitsMonitor>()
  #closed = false

  constructor(
    probes: Readonly<Record<string, AgentLimitProbe>>,
    onChange: () => void
  ) {
    this.#probes = probes
    this.#onChange = onChange
  }

  list(): AgentLimits[] {
    return [...this.#monitors.values()].map(monitor => monitor.value)
  }

  sessionOpened(preset: AgentPreset, sessionId: string): void {
    const probe = Object.hasOwn(this.#probes, preset.id)
      ? this.#probes[preset.id]
      : undefined
    if (!probe || this.#closed) return
    const existing = this.#monitors.get(preset.id)
    if (existing) {
      existing.sessions.add(sessionId)
      clearTimeout(existing.stop)
      existing.stop = undefined
      // The user may have signed in to the CLI since the failed check: a new
      // chat asks for another instead of waiting for the periodic timer.
      if (existing.value.state === 'unavailable' && !existing.running) {
        this.#recheck(existing)
      }
      return
    }
    const monitor: LimitsMonitor = {
      preset,
      probe,
      sessions: new Set([sessionId]),
      value: {
        presetId: preset.id,
        title: preset.title,
        state: 'loading',
        reached: false,
        windows: [],
        checkedAt: null
      },
      controller: new AbortController(),
      running: false,
      repeat: false,
      startedAt: 0,
      next: undefined,
      stop: undefined
    }
    this.#monitors.set(preset.id, monitor)
    this.#onChange()
    void this.#check(monitor)
  }

  sessionClosed(presetId: string, sessionId: string): void {
    const monitor = this.#monitors.get(presetId)
    if (!monitor?.sessions.delete(sessionId) || monitor.sessions.size > 0) {
      return
    }
    monitor.stop = setTimeout(() => {
      this.#remove(monitor)
      this.#onChange()
    }, LIMITS_STOP_DELAY_MS)
    monitor.stop.unref()
  }

  /** Asks for a check soon, because the turn used a part of the limit. */
  turnEnded(presetId: string): void {
    const monitor = this.#monitors.get(presetId)
    if (!monitor) return
    if (monitor.running) {
      monitor.repeat = true
    } else {
      this.#recheck(monitor)
    }
  }

  close(): void {
    this.#closed = true
    for (const monitor of this.#monitors.values()) this.#remove(monitor)
  }

  #remove(monitor: LimitsMonitor): void {
    this.#monitors.delete(monitor.preset.id)
    monitor.controller.abort()
    clearTimeout(monitor.next?.timer)
    clearTimeout(monitor.stop)
  }

  /** Keeps the earlier check when one is already planned. */
  #plan(monitor: LimitsMonitor, at: number): void {
    if (monitor.next && monitor.next.at <= at) return
    clearTimeout(monitor.next?.timer)
    const timer = setTimeout(
      () => void this.#check(monitor),
      Math.max(0, at - Date.now())
    )
    timer.unref()
    monitor.next = { at, timer }
  }

  /** Plans the earliest check that the minimum interval allows. */
  #recheck(monitor: LimitsMonitor): void {
    this.#plan(monitor, monitor.startedAt + LIMITS_MIN_INTERVAL_MS)
  }

  /** Never rejects: a failed check is a state that the user sees. */
  async #check(monitor: LimitsMonitor): Promise<void> {
    monitor.next = undefined
    monitor.running = true
    monitor.repeat = false
    monitor.startedAt = Date.now()
    const { signal } = monitor.controller
    let reading: AgentLimitReading | undefined
    try {
      reading = await monitor.probe(monitor.preset, signal)
    } catch {
      // The reason can hold account data, so it is neither logged nor shown.
    }
    if (signal.aborted) return
    monitor.running = false
    monitor.value = {
      presetId: monitor.preset.id,
      title: monitor.preset.title,
      // Old numbers must not look current after a failed check.
      state: reading ? 'available' : 'unavailable',
      reached: reading?.reached ?? false,
      windows: reading?.windows ?? [],
      checkedAt: toIsoString(Date.now())
    }
    this.#plan(
      monitor,
      monitor.startedAt +
        (monitor.repeat ? LIMITS_MIN_INTERVAL_MS : LIMITS_INTERVAL_MS)
    )
    this.#onChange()
  }
}

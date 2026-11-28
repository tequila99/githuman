import type { DatabaseSync } from 'node:sqlite'
import { Type } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { AgentModelCapabilitySchema } from '../../shared/agent-capabilities/schemas.ts'
import {
  AGENT_LEVEL_CATEGORY,
  AGENT_MODEL_CATEGORY
} from '../../shared/agent-templates/constants.ts'
import type {
  AgentCapabilities,
  AgentCapabilityChoice,
  AgentModelCapability
} from '../../shared/agent-capabilities/types.ts'
import type {
  AgentConfigOption,
  AgentPresetInfo
} from '../../shared/agents/types.ts'
import { AgentSessionError, UnknownAgentPresetError } from '../errors/agents.ts'

// Time that a refresh spends on switching models; later models keep their old levels.
const PROBE_BUDGET_MS = 60_000
// Extra time after the budget for the last switch to answer, before the refresh stops.
const PROBE_GRACE_MS = 15_000
// A refresh reads the levels of at most this many models.
const MAX_PROBE_MODELS = 60

interface CapabilityRow {
  payload_json: string
  updated_at: string
}

// The stored list is checked on read, so a damaged row reads as empty.
const StoredModelsSchema = Type.Array(AgentModelCapabilitySchema)

/** A short-lived agent session that a refresh reads and then closes. */
export interface CapabilityProbe {
  config: () => AgentConfigOption[]
  setConfig: (configId: string, value: string) => Promise<void>
  close: () => void
}

function setting(
  options: readonly AgentConfigOption[],
  category: string
): AgentConfigOption | undefined {
  return options.find(
    item => item.category === category || item.id === category
  )
}

function choices(
  option: AgentConfigOption | undefined
): AgentCapabilityChoice[] {
  return (option?.options ?? []).map(choice => ({
    value: choice.value,
    name: choice.name
  }))
}

/**
 * What the agents listed in their settings (ADR 0136). Sessions feed it for
 * free; a refresh opens a probe session to read the levels of every model.
 */
export class AgentCapabilitiesService {
  readonly #db: DatabaseSync
  readonly #now: () => Date
  readonly #refreshing = new Map<string, Promise<AgentCapabilities>>()
  #presets: () => AgentPresetInfo[] = () => []
  #openProbe: (presetId: string) => Promise<CapabilityProbe> = () =>
    Promise.reject(new AgentSessionError('No agent registry is attached.'))

  constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
    this.#db = db
    this.#now = now
  }

  /**
   * Gives the service the agents. The session registry needs this service for
   * its settings events, so it can only exist after it.
   */
  attach(source: {
    presets: () => AgentPresetInfo[]
    openProbe: (presetId: string) => Promise<CapabilityProbe>
  }): void {
    this.#presets = source.presets
    this.#openProbe = source.openProbe
  }

  get(presetId: string): AgentCapabilities {
    if (!this.#presets().some(item => item.id === presetId)) {
      throw new UnknownAgentPresetError(`Unknown agent "${presetId}"`)
    }
    return this.#read(presetId)
  }

  /**
   * Notes the settings of a running session. The session shows the levels of
   * its current model only, so the levels of other models stay as they were.
   * A failure here must never break the session, so the caller catches it.
   */
  record(presetId: string, options: readonly AgentConfigOption[]): void {
    const model = setting(options, AGENT_MODEL_CATEGORY)
    if (model?.type !== 'select' || !model.options?.length) {
      return
    }
    const level = setting(options, AGENT_LEVEL_CATEGORY)
    const known = new Map(
      this.#read(presetId).models.map(item => [item.value, item.levels])
    )
    const models: AgentModelCapability[] = choices(model).map(item => ({
      ...item,
      levels:
        item.value === model.currentValue
          ? level?.type === 'select'
            ? choices(level)
            : []
          : (known.get(item.value) ?? null)
    }))
    this.#write(presetId, models)
  }

  /** Starts one probe per agent; a second caller waits for the same result. */
  refresh(presetId: string): Promise<AgentCapabilities> {
    if (!this.#presets().some(item => item.id === presetId)) {
      return Promise.reject(
        new UnknownAgentPresetError(`Unknown agent "${presetId}"`)
      )
    }
    const running = this.#refreshing.get(presetId)
    if (running) {
      return running
    }
    const next = this.#probe(presetId).finally(() => {
      this.#refreshing.delete(presetId)
    })
    this.#refreshing.set(presetId, next)
    return next
  }

  async #probe(presetId: string): Promise<AgentCapabilities> {
    const probe = await this.#openProbe(presetId)
    // An agent that never answers must not keep the refresh and its process alive.
    const timer = new AbortController()
    const expired = setTimeout(
      () => timer.abort(),
      PROBE_BUDGET_MS + PROBE_GRACE_MS
    )
    const timeout = new Promise<never>((_resolve, reject) => {
      timer.signal.addEventListener('abort', () => {
        reject(
          new AgentSessionError(
            'The agent did not answer in time while it listed its models.'
          )
        )
      })
    })
    timeout.catch(() => {})
    try {
      return await Promise.race([
        this.#readProbe(presetId, probe, timer.signal),
        timeout
      ])
    } finally {
      clearTimeout(expired)
      probe.close()
    }
  }

  async #readProbe(
    presetId: string,
    probe: CapabilityProbe,
    signal: AbortSignal
  ): Promise<AgentCapabilities> {
    const model = setting(probe.config(), AGENT_MODEL_CATEGORY)
    if (model?.type !== 'select' || !model.options?.length) {
      throw new AgentSessionError(
        'The agent does not list models in its settings.'
      )
    }
    const known = new Map(
      this.#read(presetId).models.map(item => [item.value, item.levels])
    )
    // The current model goes first: its levels need no switch.
    const ordered = [
      ...choices(model).filter(item => item.value === model.currentValue),
      ...choices(model).filter(item => item.value !== model.currentValue)
    ].slice(0, MAX_PROBE_MODELS)
    const deadline = this.#now().getTime() + PROBE_BUDGET_MS
    const found = new Map<string, AgentModelCapability['levels']>()
    for (const item of ordered) {
      // After the timeout the caller has the error and the probe is closed.
      if (signal.aborted) {
        break
      }
      try {
        if (item.value !== model.currentValue) {
          if (this.#now().getTime() > deadline) {
            continue
          }
          await probe.setConfig(model.id, item.value)
        }
        const level = setting(probe.config(), AGENT_LEVEL_CATEGORY)
        found.set(item.value, level?.type === 'select' ? choices(level) : [])
      } catch {
        // One model that the agent refuses must not hide the others.
      }
    }
    if (signal.aborted) {
      throw new AgentSessionError(
        'The agent did not answer in time while it listed its models.'
      )
    }
    this.#write(
      presetId,
      choices(model).map(item => ({
        ...item,
        levels: found.get(item.value) ?? known.get(item.value) ?? null
      }))
    )
    return this.#read(presetId)
  }

  #read(presetId: string): AgentCapabilities {
    const row = this.#row(presetId)
    if (!row) {
      return { presetId, updatedAt: null, models: [] }
    }
    // A damaged row reads as empty: the next probe or `record()` then rewrites it.
    let models: unknown
    try {
      models = JSON.parse(row.payload_json)
    } catch {
      models = null
    }
    return {
      presetId,
      updatedAt: row.updated_at,
      models: Value.Check(StoredModelsSchema, models) ? models : []
    }
  }

  #row(presetId: string): CapabilityRow | undefined {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- node:sqlite rows are untyped; the columns are fixed by the query
    return this.#db
      .prepare(
        'SELECT payload_json, updated_at FROM agent_capabilities WHERE preset_id=?'
      )
      .get(presetId) as unknown as CapabilityRow | undefined
  }

  /** Skips the write when the lists did not change, so a busy session costs nothing. */
  #write(presetId: string, models: AgentModelCapability[]): void {
    const payload = JSON.stringify(models)
    if (this.#row(presetId)?.payload_json === payload) {
      return
    }
    this.#db
      .prepare(
        `INSERT INTO agent_capabilities (preset_id, payload_json, updated_at)
         VALUES (?,?,?)
         ON CONFLICT(preset_id) DO UPDATE SET payload_json=excluded.payload_json, updated_at=excluded.updated_at`
      )
      .run(presetId, payload, this.#now().toISOString())
  }
}

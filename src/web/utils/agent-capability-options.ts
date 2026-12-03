import { DEFAULT_AGENT_LEVELS } from '@/api/types'
import type { AgentModelCapability } from '@/api/types'

// Level that the form picks first when the old one is not offered.
const PREFERRED_LEVEL = 'medium'

export interface CapabilityOption {
  value: string
  label: string
  /** True for a saved value that the agent does not list now. */
  notListed: boolean
}

/**
 * - known: the agent listed levels for this model.
 * - unknown: no session showed the levels of this model; the form offers all known levels.
 * - none: the agent offers no level for this model; the template must use null.
 */
export type LevelState = 'known' | 'unknown' | 'none'

function label(value: string, name: string): string {
  return name === value || name === '' ? value : `${name} (${value})`
}

/** The saved value stays visible when the agent no longer lists it. */
function withSaved(
  options: CapabilityOption[],
  saved: string | null | undefined,
  notListedLabel: (value: string) => string
): CapabilityOption[] {
  if (!saved || options.some(option => option.value === saved)) {
    return options
  }
  return [
    { value: saved, label: notListedLabel(saved), notListed: true },
    ...options
  ]
}

export function modelOptions(
  models: readonly AgentModelCapability[],
  saved: string | null | undefined,
  notListedLabel: (value: string) => string
): CapabilityOption[] {
  return withSaved(
    models.map(model => ({
      value: model.value,
      label: label(model.value, model.name),
      notListed: false
    })),
    saved,
    notListedLabel
  )
}

export function levelOptions(
  models: readonly AgentModelCapability[],
  modelId: string | null,
  saved: string | null | undefined,
  notListedLabel: (value: string) => string
): { options: CapabilityOption[]; state: LevelState } {
  const model = models.find(item => item.value === modelId)
  if (model?.levels) {
    const options = model.levels.map(level => ({
      value: level.value,
      label: label(level.value, level.name),
      notListed: false
    }))
    return options.length === 0
      ? { options, state: 'none' }
      : {
          options: withSaved(options, saved, notListedLabel),
          state: 'known'
        }
  }
  // Without the levels of this model, every level that any model showed is a fair offer.
  const seen = new Map<string, string>()
  for (const item of models) {
    for (const level of item.levels ?? []) {
      seen.set(level.value, level.name)
    }
  }
  const options =
    seen.size > 0
      ? [...seen].map(([value, name]) => ({
          value,
          label: label(value, name),
          notListed: false
        }))
      : DEFAULT_AGENT_LEVELS.map(value => ({
          value,
          label: value,
          notListed: false
        }))
  return {
    options: withSaved(options, saved, notListedLabel),
    state: 'unknown'
  }
}

/** Keeps the wanted level when it is offered, else the preferred one, else the first. */
export function pickLevel(
  options: readonly CapabilityOption[],
  wanted: string
): string {
  for (const value of [wanted, PREFERRED_LEVEL]) {
    if (options.some(option => option.value === value)) {
      return value
    }
  }
  return options[0]?.value ?? ''
}

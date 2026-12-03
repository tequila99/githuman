interface PresetLike {
  id: string
  title: string
  available: boolean
}

export interface PresetOption {
  value: string
  label: string
  disable: boolean
}

/**
 * Builds the options of an agent select.
 * `keepSelectable` lets a form keep an unavailable agent that it already shows.
 */
export function presetOptions(
  presets: readonly PresetLike[],
  unavailableLabel: string,
  keepSelectable?: string
): PresetOption[] {
  return presets.map(preset => ({
    value: preset.id,
    label: preset.available
      ? preset.title
      : `${preset.title} (${unavailableLabel})`,
    disable: !preset.available && preset.id !== keepSelectable
  }))
}

/** One caption for a template: agent, model and level. */
export function templateCaption(
  presetTitle: string | undefined,
  template: { presetId: string; modelId: string; level: string | null },
  noLevelLabel: string
): string {
  return `${presetTitle ?? template.presetId} · ${template.modelId} · ${template.level ?? noLevelLabel}`
}

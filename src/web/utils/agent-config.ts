import type { AgentConfigOption } from '@/api/types'

/** The agent's setting of a semantic category (`model`, `mode`, …), if it has one. */
export function optionByCategory(
  options: readonly AgentConfigOption[],
  category: string
): AgentConfigOption | undefined {
  return options.find(o => o.category === category && o.type === 'select')
}

/**
 * The value after the current one in a select setting, wrapping around — what
 * Shift+Tab cycles the mode through. undefined when there is nothing to switch to.
 */
export function nextOptionValue(option: AgentConfigOption): string | undefined {
  const values = (option.options ?? []).map(choice => choice.value)
  if (values.length < 2) return undefined
  const index = values.indexOf(String(option.currentValue))
  return values[(index + 1) % values.length]
}

/**
 * Splits the settings of a chat for the composer. The row shows only the
 * model and the reasoning level; the menu holds the mode and everything else.
 */
export function splitComposerOptions(options: readonly AgentConfigOption[]): {
  model: AgentConfigOption | undefined
  level: AgentConfigOption | undefined
  menu: AgentConfigOption[]
} {
  const model = optionByCategory(options, 'model')
  const level = optionByCategory(options, 'thought_level')
  const rest = options.filter(o => o !== model && o !== level)
  // The mode is the setting that the user changes most often, so it comes first.
  const mode = optionByCategory(rest, 'mode')
  const menu = mode ? [mode, ...rest.filter(o => o !== mode)] : rest
  return { model, level, menu }
}

/** The name of the current choice of a select setting; the setting name when no value is set. */
export function selectValueName(option: AgentConfigOption): string {
  const choice = option.options?.find(c => c.value === option.currentValue)
  if (choice) return choice.name
  return option.currentValue === '' ? option.name : String(option.currentValue)
}

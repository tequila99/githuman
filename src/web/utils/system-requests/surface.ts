import { limitAgentText, plainText } from './text'

// Catalog of the A2UI messages that the host builds (Basic Catalog, v1.0).
const CATALOG_ID =
  'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'
// One surface per system request.
export const SYSTEM_SURFACE_ID = 'request'

export type A2uiComponent = Record<string, unknown>
export type A2uiMessage = Record<string, unknown>

/** The refusal of an action whose input no longer matches the request. */
export class SystemRequestStaleError extends Error {}

/** The refusal of an action on a request that someone else already decided. */
export class SystemRequestResolvedError extends Error {}

/** The refusal of an approval that lacks the explicit confirmation. */
export class SystemRequestNotConfirmedError extends Error {}

/** The refusal of an approval whose scope the card cannot show in full. */
export class SystemRequestPartialScopeError extends Error {}

/** The refusal of an action after the request expired or its chat closed. */
export class SystemRequestExpiredError extends Error {}

/** A built request: the A2UI messages and the labels of its host actions. */
export interface SystemRequestSurface {
  messages: A2uiMessage[]
}

/** Text of the host itself or of the server; Markdown is escaped. */
export function textComponent(
  id: string,
  value: string,
  variant: 'body' | 'caption' = 'body'
): A2uiComponent {
  return { id, component: 'Text', text: plainText(value), variant }
}

/** A button that sends a named action with values from the data model. */
export function buttonComponents(
  id: string,
  label: string,
  action: string,
  options: {
    primary?: boolean
    context?: Record<string, unknown>
    requiredPaths?: string[]
    message?: string
  } = {}
): A2uiComponent[] {
  const checks = (options.requiredPaths ?? []).map(path => ({
    condition: { '@call': 'required', args: { value: { '@path': path } } },
    message: options.message ?? ''
  }))
  return [
    {
      id,
      component: 'Button',
      variant: options.primary ? 'primary' : 'default',
      child: `${id}Label`,
      action: { event: { name: action, context: options.context ?? {} } },
      ...(checks.length > 0 ? { '@checks': checks } : {})
    },
    textComponent(`${id}Label`, label)
  ]
}

/**
 * The nested area for text that an agent controls. A caption names the source;
 * the text is cut to the limits and shown line by line.
 */
export function agentTextComponents(
  id: string,
  label: string,
  value: string,
  max: number
): { root: string; components: A2uiComponent[] } | null {
  const lines = limitAgentText(value, max)
  if (lines.length === 0) return null
  const ids = lines.map((_, index) => `${id}Line${index}`)
  return {
    root: id,
    components: [
      { id, component: 'Card', child: `${id}Body` },
      {
        id: `${id}Body`,
        component: 'Column',
        children: [`${id}Label`, ...ids]
      },
      textComponent(`${id}Label`, label, 'caption'),
      ...lines.map((line, index) => textComponent(ids[index]!, line))
    ]
  }
}

/** A choice list. `mutuallyExclusive` selects one value, otherwise several. */
export function choiceComponent(
  id: string,
  label: string,
  options: { value: string; label: string }[],
  path: string,
  multiple: boolean
): A2uiComponent {
  return {
    id,
    component: 'ChoicePicker',
    variant: multiple ? 'multipleSelection' : 'mutuallyExclusive',
    label: plainText(label),
    options: options.map(option => ({
      value: option.value,
      label: option.label
    })),
    value: { '@path': path }
  }
}

/** The messages of a surface with its first data model. */
export function surfaceMessages(
  components: A2uiComponent[],
  dataModel: Record<string, unknown>
): A2uiMessage[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: SYSTEM_SURFACE_ID,
        catalogId: CATALOG_ID,
        components,
        dataModel
      }
    },
    {
      version: '1.0',
      updateDataModel: {
        surfaceId: SYSTEM_SURFACE_ID,
        path: '/',
        value: dataModel
      }
    }
  ]
}

/** Key of a card: it changes when the set of options changes. */
export function optionsKey(options: readonly { value: string }[]): string {
  return options.map(option => option.value).join('\n')
}

/** The one selected value of a single choice, checked against current options. */
export function readChoice(
  context: Record<string, unknown>,
  key: string,
  allowed: readonly string[]
): string {
  const value = context[key]
  const selected = Array.isArray(value) ? value[0] : value
  if (typeof selected !== 'string' || !allowed.includes(selected)) {
    throw new SystemRequestStaleError('The choice is not available any more.')
  }
  return selected
}

/** The selected values of a multiple choice; at least one, all still allowed. */
export function readChoices(
  context: Record<string, unknown>,
  key: string,
  allowed: readonly string[]
): string[] {
  const value = context[key]
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every(
      (item): item is string =>
        typeof item === 'string' && allowed.includes(item)
    )
  ) {
    throw new SystemRequestStaleError('The choice is not available any more.')
  }
  return [...new Set(value)]
}

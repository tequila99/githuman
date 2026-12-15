import {
  buttonComponents,
  choiceComponent,
  readChoice,
  surfaceMessages,
  textComponent,
  type A2uiComponent,
  type SystemRequestSurface
} from './surface'

// Data model path of the selected agent.
const CHOICE_PATH = '/choice'

// Prefix of an option value that names a template.
export const TEMPLATE_PREFIX = 'template:'
// Prefix of an option value that names a preset.
export const PRESET_PREFIX = 'preset:'

export interface AgentChoiceOption {
  /** `template:<id>` or `preset:<id>`. */
  value: string
  label: string
}

export interface AgentChoiceLabels {
  agent: string
  start: string
  reject: string
  pick: string
}

export interface AgentChoiceInput {
  options: AgentChoiceOption[]
  selected: string | null
  /** Lines of text from the server or the host, shown above the choice. */
  info: string[]
  labels: AgentChoiceLabels
}

/** Actions of the card; the host maps each name to a store call. */
export const AGENT_CHOICE_ACTIONS = {
  start: 'start',
  reject: 'reject'
} as const

/** The choice of an agent: one template or one preset, then "start". */
export function buildAgentChoice(
  input: AgentChoiceInput
): SystemRequestSurface {
  const infoIds = input.info.map((_, index) => `info${index}`)
  const selected =
    input.selected && input.options.some(item => item.value === input.selected)
      ? [input.selected]
      : []
  const components: A2uiComponent[] = [
    {
      id: 'root',
      component: 'Column',
      children: [...infoIds, 'picker', 'buttons']
    },
    ...input.info.map((line, index) =>
      textComponent(infoIds[index]!, line, 'caption')
    ),
    choiceComponent(
      'picker',
      input.labels.agent,
      input.options,
      CHOICE_PATH,
      false
    ),
    { id: 'buttons', component: 'Row', children: ['start', 'reject'] },
    ...buttonComponents(
      'start',
      input.labels.start,
      AGENT_CHOICE_ACTIONS.start,
      {
        primary: true,
        context: { choice: { '@path': CHOICE_PATH } },
        requiredPaths: [CHOICE_PATH],
        message: input.labels.pick
      }
    ),
    ...buttonComponents(
      'reject',
      input.labels.reject,
      AGENT_CHOICE_ACTIONS.reject
    )
  ]
  return { messages: surfaceMessages(components, { choice: selected }) }
}

/** The option value that a start action carries; throws when it is stale. */
export function readAgentChoice(
  context: Record<string, unknown>,
  options: readonly AgentChoiceOption[]
): string {
  return readChoice(
    context,
    'choice',
    options.map(option => option.value)
  )
}

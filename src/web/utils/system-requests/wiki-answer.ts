import {
  buttonComponents,
  choiceComponent,
  surfaceMessages,
  textComponent,
  type A2uiComponent,
  type SystemRequestSurface
} from './surface'
import { AGENT_NAME_MAX, limitLine } from './text'
import { TARGETS_PATH, type WikiTargetOption } from './wiki-targets'

export interface WikiAnswerLabels {
  title: string
  targets: string
  save: string
  pick: string
}

export interface WikiAnswerInput {
  options: WikiTargetOption[]
  selected: string[]
  labels: WikiAnswerLabels
}

/** Actions of the card; the host maps each name to a store call. */
export const WIKI_ANSWER_ACTIONS = { save: 'save' } as const

/** The save of a finished query answer into wikis. */
export function buildWikiAnswer(input: WikiAnswerInput): SystemRequestSurface {
  const components: A2uiComponent[] = [
    {
      id: 'root',
      component: 'Column',
      children: ['title', 'picker', 'save']
    },
    textComponent('title', input.labels.title, 'caption'),
    choiceComponent(
      'picker',
      input.labels.targets,
      input.options.map(option => ({
        value: option.value,
        label: limitLine(option.label, AGENT_NAME_MAX)
      })),
      TARGETS_PATH,
      true
    ),
    ...buttonComponents('save', input.labels.save, WIKI_ANSWER_ACTIONS.save, {
      primary: true,
      context: { targets: { '@path': TARGETS_PATH } },
      requiredPaths: [TARGETS_PATH],
      message: input.labels.pick
    })
  ]
  return {
    messages: surfaceMessages(components, {
      targets: input.selected.filter(id =>
        input.options.some(option => option.value === id)
      )
    })
  }
}

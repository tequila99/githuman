import {
  agentTextComponents,
  buttonComponents,
  choiceComponent,
  readChoices,
  surfaceMessages,
  textComponent,
  type A2uiComponent,
  type SystemRequestSurface
} from './surface'
import { AGENT_NAME_MAX, AGENT_REASON_MAX, limitLine } from './text'

// Data model path of the selected wikis.
export const TARGETS_PATH = '/targets'

export interface WikiTargetOption {
  value: string
  label: string
}

export interface WikiTargetsLabels {
  title: string
  targets: string
  reason: string
  newWiki: string
  confirm: string
  openNewWiki: string
  cancel: string
  pick: string
}

export interface WikiTargetsInput {
  options: WikiTargetOption[]
  selected: string[]
  /** Reason of the librarian; text under the control of an agent. */
  reason: string
  /** Name of a wiki that the librarian proposes to create. */
  newWikiName: string | null
  labels: WikiTargetsLabels
}

/** Actions of the card; the host maps each name to a store call. */
export const WIKI_TARGETS_ACTIONS = {
  confirm: 'confirm',
  openNewWiki: 'openNewWiki',
  cancel: 'cancel'
} as const

/** The confirmation of the wikis that a librarian proposes. */
export function buildWikiTargets(
  input: WikiTargetsInput
): SystemRequestSurface {
  const reason = agentTextComponents(
    'reason',
    input.labels.reason,
    input.reason,
    AGENT_REASON_MAX
  )
  const name = input.newWikiName
    ? agentTextComponents(
        'newWiki',
        input.labels.newWiki,
        limitLine(input.newWikiName, AGENT_NAME_MAX),
        AGENT_NAME_MAX
      )
    : null
  const options = input.options.map(option => ({
    value: option.value,
    label: limitLine(option.label, AGENT_NAME_MAX)
  }))
  const children = [
    'title',
    ...(reason ? [reason.root] : []),
    'picker',
    ...(name ? [name.root, 'openNewWiki'] : []),
    'buttons'
  ]
  const components: A2uiComponent[] = [
    { id: 'root', component: 'Column', children },
    textComponent('title', input.labels.title, 'caption'),
    ...(reason?.components ?? []),
    choiceComponent(
      'picker',
      input.labels.targets,
      options,
      TARGETS_PATH,
      true
    ),
    ...(name?.components ?? []),
    ...(name
      ? buttonComponents(
          'openNewWiki',
          input.labels.openNewWiki,
          WIKI_TARGETS_ACTIONS.openNewWiki
        )
      : []),
    { id: 'buttons', component: 'Row', children: ['confirm', 'cancel'] },
    ...buttonComponents(
      'confirm',
      input.labels.confirm,
      WIKI_TARGETS_ACTIONS.confirm,
      {
        primary: true,
        context: { targets: { '@path': TARGETS_PATH } },
        requiredPaths: [TARGETS_PATH],
        message: input.labels.pick
      }
    ),
    ...buttonComponents(
      'cancel',
      input.labels.cancel,
      WIKI_TARGETS_ACTIONS.cancel
    )
  ]
  return {
    messages: surfaceMessages(components, {
      targets: input.selected.filter(id =>
        input.options.some(option => option.value === id)
      )
    })
  }
}

/** The wikis that a confirm action carries; throws when one is stale. */
export function readWikiTargets(
  context: Record<string, unknown>,
  options: readonly WikiTargetOption[]
): string[] {
  return readChoices(
    context,
    'targets',
    options.map(option => option.value)
  )
}

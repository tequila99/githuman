import {
  agentTextComponents,
  buttonComponents,
  choiceComponent,
  surfaceMessages,
  textComponent,
  SystemRequestNotConfirmedError,
  type A2uiComponent,
  type SystemRequestSurface
} from './surface'
import { AGENT_REASON_MAX, limitLine } from './text'

// Data model path of the explicit confirmation.
const CONFIRM_PATH = '/confirmed'
// Value of the one confirmation option.
const CONFIRM_VALUE = 'confirmed'
// Titles of the changed documents that the card lists before "and N more".
export const LIFECYCLE_TITLES_SHOWN = 5
// Longest title of a document in the card.
export const LIFECYCLE_TITLE_MAX = 120

/** Actions of the card; the host maps each name to a store call. */
export const LIFECYCLE_ACTIONS = {
  approve: 'approve',
  reject: 'reject',
  open: 'open'
} as const

export interface LifecycleDocument {
  title: string
  status: string
}

export interface LifecycleLabels {
  verdict: string
  reason: string
  documents: string
  more: string
  blocked: string
  confirm: string
  approve: string
  reject: string
  open: string
  pick: string
}

export interface LifecycleActionInput {
  /** Already localized name of the command. */
  command: string
  verdict: string | null
  reason: string
  documents: LifecycleDocument[]
  /** Why the server blocks the approval; null when it is ready. */
  problem: string | null
  labels: LifecycleLabels
}

/**
 * The confirmation of one lifecycle package. The approve button exists only
 * when the server marks the package ready, and it needs the one-option choice:
 * a `CheckBox` with `false` would not block the button.
 */
export function buildLifecycleAction(
  input: LifecycleActionInput
): SystemRequestSurface {
  const shown = input.documents.slice(0, LIFECYCLE_TITLES_SHOWN)
  const left = input.documents.length - shown.length
  const lineIds = shown.map((_, index) => `doc${index}`)
  const reason = agentTextComponents(
    'reason',
    input.labels.reason,
    input.reason,
    AGENT_REASON_MAX
  )
  const ready = input.problem === null
  const children = [
    'command',
    ...(input.verdict ? ['verdict'] : []),
    ...(reason ? [reason.root] : []),
    'docsLabel',
    ...lineIds,
    ...(left > 0 ? ['more'] : []),
    ...(ready ? ['confirm'] : ['blocked']),
    'buttons'
  ]
  const buttons = [
    ...(ready ? [LIFECYCLE_ACTIONS.approve] : []),
    LIFECYCLE_ACTIONS.reject,
    LIFECYCLE_ACTIONS.open
  ]
  const components: A2uiComponent[] = [
    { id: 'root', component: 'Column', children },
    textComponent('command', input.command),
    ...(input.verdict
      ? [
          textComponent(
            'verdict',
            `${input.labels.verdict}: ${input.verdict}`,
            'caption'
          )
        ]
      : []),
    ...(reason ? reason.components : []),
    textComponent('docsLabel', input.labels.documents, 'caption'),
    ...shown.map((item, index) =>
      textComponent(
        lineIds[index]!,
        `${limitLine(item.title, LIFECYCLE_TITLE_MAX)} → ${item.status}`
      )
    ),
    ...(left > 0 ? [textComponent('more', input.labels.more, 'caption')] : []),
    ...(ready
      ? [
          choiceComponent(
            'confirm',
            input.labels.confirm,
            [{ value: CONFIRM_VALUE, label: input.labels.confirm }],
            CONFIRM_PATH,
            true
          )
        ]
      : [textComponent('blocked', input.problem ?? input.labels.blocked)]),
    { id: 'buttons', component: 'Row', children: buttons },
    ...(ready
      ? buttonComponents(
          LIFECYCLE_ACTIONS.approve,
          input.labels.approve,
          LIFECYCLE_ACTIONS.approve,
          {
            primary: true,
            context: { confirmed: { '@path': CONFIRM_PATH } },
            requiredPaths: [CONFIRM_PATH],
            message: input.labels.pick
          }
        )
      : []),
    ...buttonComponents(
      LIFECYCLE_ACTIONS.reject,
      input.labels.reject,
      LIFECYCLE_ACTIONS.reject
    ),
    ...buttonComponents(
      LIFECYCLE_ACTIONS.open,
      input.labels.open,
      LIFECYCLE_ACTIONS.open
    )
  ]
  return { messages: surfaceMessages(components, { confirmed: [] }) }
}

/** A result without buttons, shown after the decision. */
export function buildLifecycleResult(text: string): SystemRequestSurface {
  return {
    messages: surfaceMessages(
      [
        { id: 'root', component: 'Column', children: ['result'] },
        textComponent('result', text)
      ],
      {}
    )
  }
}

/** Throws unless the approve action carries the explicit confirmation. */
export function readLifecycleConfirmed(context: Record<string, unknown>): void {
  const value = context.confirmed
  if (!Array.isArray(value) || !value.includes(CONFIRM_VALUE)) {
    throw new SystemRequestNotConfirmedError('The package is not confirmed.')
  }
}

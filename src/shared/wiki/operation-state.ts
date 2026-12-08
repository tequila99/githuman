import type { WikiOperationState } from './types.ts'

// Terminal operations no longer need a librarian session.
const TERMINAL_STATES: readonly string[] = [
  'completed',
  'failed',
  'cancelled',
  'interrupted'
]
// Only these states keep an operation visible in the menu.
const ACTIVE_STATES: readonly string[] = [
  'awaiting_choice',
  'awaiting_targets',
  'queued',
  'running'
]

export function isTerminalOperationState(
  state: string
): state is Extract<
  WikiOperationState,
  'completed' | 'failed' | 'cancelled' | 'interrupted'
> {
  return TERMINAL_STATES.includes(state)
}

export function isActiveIngest(operation: {
  kind: string
  state: string
}): boolean {
  return operation.kind === 'ingest' && ACTIVE_STATES.includes(operation.state)
}

/** Every operation kind runs a librarian, so every active one shows in the menu (ADR 0157). */
export function isActiveLibrarian(operation: { state: string }): boolean {
  return ACTIVE_STATES.includes(operation.state)
}

export function needsDecision(operation: { state: string }): boolean {
  return (
    operation.state === 'awaiting_choice' ||
    operation.state === 'awaiting_targets'
  )
}

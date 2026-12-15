import type { WikiOperation } from '@/api/types'

export type WikiRequestKind = 'choice' | 'targets' | 'answer'

/**
 * The question that a wiki operation asks of its user now, or null.
 * `saved` holds queries whose answer a chat card already saved.
 */
export function wikiRequestKind(
  operation: WikiOperation,
  saved: ReadonlySet<string>
): WikiRequestKind | null {
  if (operation.state === 'awaiting_choice') return 'choice'
  if (operation.state === 'awaiting_targets') return 'targets'
  return operation.kind === 'query' &&
    operation.state === 'completed' &&
    operation.answer !== null &&
    !operation.answerExpired &&
    !saved.has(operation.id)
    ? 'answer'
    : null
}

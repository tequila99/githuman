import type { WikiOperation } from '@/api/types'
import { needsDecision } from '../../shared/wiki/operation-state'

type Translate = (key: string, named?: Record<string, unknown>) => string

/** Text that names the work of a librarian operation: the note, the question or the wiki. */
export function wikiOperationCaption(t: Translate, operation: WikiOperation) {
  const subject =
    operation.note?.path ??
    operation.question ??
    operation.targets[0]?.wikiName ??
    ''
  const step =
    operation.kind === 'ingest' && operation.phase === 'routing'
      ? 'routing'
      : operation.kind
  const activity = t(`wiki.activity.${step}`, { name: subject })
  const waiting = needsDecision(operation)
  return {
    subject,
    activity,
    waiting,
    caption: waiting
      ? `${activity} · ${t('wiki.ingest.needsDecision')}`
      : activity
  }
}

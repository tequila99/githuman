import type { WikiOperation } from '@/api/types'

export function operation(
  id: string,
  overrides: Partial<WikiOperation> = {}
): WikiOperation {
  return {
    id,
    kind: 'ingest',
    state: 'running',
    phase: 'ingesting',
    wikiIds: [],
    question: null,
    answer: null,
    answerExpired: false,
    currentWikiId: null,
    note: { storageId: 's', noteId: 'n', path: 'Note.md' },
    presetId: null,
    launch: null,
    sessionId: null,
    requesterSessionId: null,
    routeProposal: null,
    targets: [],
    report: null,
    error: null,
    createdAt: '',
    startedAt: null,
    finishedAt: null,
    expiresAt: null,
    ...overrides
  }
}

/** Puts an operation into the store list and selects it, as the dialog does. */
export function selectOperation(
  store: {
    operations: WikiOperation[]
    selectedId: string | null
  },
  next: WikiOperation
): void {
  store.operations = [
    next,
    ...store.operations.filter(item => item.id !== next.id)
  ]
  store.selectedId = next.id
}

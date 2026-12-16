import { apiGet, apiPost } from '@/api/client'
import type {
  AgentStartChoice,
  StartWikiIngestInput,
  ScanWikiIngestInput,
  WikiIngestScan,
  StartWikiLintInput,
  WikiOperation,
  WikiQueryInput,
  WikiSaveAnswerInput
} from '@/api/types'

export interface WikiOperationTargetsInput {
  wikiIds: string[]
  newWiki?: {
    requestId: string
    name: string
    description?: string
    language: 'en' | 'ru'
  }
}

export interface WikiTranscriptEntry {
  at: string
  kind: string
  text: string
}

const operationPath = (id: string) =>
  '/api/wiki/operations/' + encodeURIComponent(id)

export const wikiOperationsApi = {
  list: (active = false, signal?: AbortSignal) =>
    apiGet<{ operations: WikiOperation[] }>(
      '/api/wiki/operations' + (active ? '?active=true' : ''),
      signal
    ),
  scan: (input: ScanWikiIngestInput) =>
    apiPost<WikiIngestScan>('/api/wiki/ingest/scan', input),
  start: (input: StartWikiIngestInput) =>
    apiPost<WikiOperation>('/api/wiki/operations', input),
  startLint: (input: StartWikiLintInput) =>
    apiPost<WikiOperation>('/api/wiki/lint', input),
  query: (input: WikiQueryInput) =>
    apiPost<WikiOperation>('/api/wiki/queries', input),
  saveAnswer: (id: string, input: WikiSaveAnswerInput) =>
    apiPost<WikiOperation>(operationPath(id) + '/save', input),
  get: (id: string, signal?: AbortSignal) =>
    apiGet<WikiOperation>(operationPath(id), signal),
  choose: (id: string, choice: AgentStartChoice | null) =>
    apiPost<WikiOperation>(operationPath(id) + '/choice', { choice }),
  targets: (id: string, input: WikiOperationTargetsInput) =>
    apiPost<WikiOperation>(operationPath(id) + '/targets', input),
  cancel: (id: string) => apiPost<WikiOperation>(operationPath(id) + '/cancel'),
  transcript: (id: string, signal?: AbortSignal) =>
    apiGet<{ entries: WikiTranscriptEntry[] }>(
      operationPath(id) + '/transcript',
      signal
    )
}

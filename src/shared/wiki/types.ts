import type { Static } from '@sinclair/typebox'
import type {
  CreateWikiBody,
  StartWikiIngestBody,
  UpdateWikiBody,
  WikiCheckSchema,
  WikiFindingSchema,
  WikiLanguageSchema,
  WikiListSchema,
  WikiOperationSchema,
  WikiOperationTargetSchema,
  WikiPageSchema,
  WikiPageSummarySchema,
  WikiPageTypeSchema,
  WikiPagesSchema,
  WikiSchema,
  WikiSearchItemSchema,
  WikiSearchResultSchema,
  WikiSnapshotSchema,
  WikiToolCommitBody,
  WikiToolCreateBody,
  WikiToolPutPageBody,
  WikiToolReadSourceBody,
  WikiToolSubmitReportBody,
  WikiToolUpdateBody
} from './schemas.ts'

export type Wiki = Static<typeof WikiSchema>
export type WikiList = Static<typeof WikiListSchema>
export type WikiLanguage = Static<typeof WikiLanguageSchema>
export type WikiPageType = Static<typeof WikiPageTypeSchema>
export type WikiPageSummary = Static<typeof WikiPageSummarySchema>
export type WikiPages = Static<typeof WikiPagesSchema>
export type WikiPage = Static<typeof WikiPageSchema>
export type WikiSnapshot = Static<typeof WikiSnapshotSchema>
export type WikiSearchItem = Static<typeof WikiSearchItemSchema>
export type WikiSearchResult = Static<typeof WikiSearchResultSchema>
export type WikiFinding = Static<typeof WikiFindingSchema>
export type WikiCheck = Static<typeof WikiCheckSchema>
export type CreateWikiInput = Static<typeof CreateWikiBody>
export type UpdateWikiInput = Static<typeof UpdateWikiBody>
export type WikiToolCreateInput = Static<typeof WikiToolCreateBody>
export type WikiToolUpdateInput = Static<typeof WikiToolUpdateBody>

/** Kinds of long server operations. Stage 0151 implements ingest. */
export type WikiOperationKind =
  | 'route'
  | 'ingest'
  | 'query'
  | 'lint'
  | 'save_answer'
/** Operation states shared by every kind. */
export type WikiOperationState =
  | 'awaiting_choice'
  | 'awaiting_targets'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted'
/** Outcome of one wiki target of an operation. */
export type WikiOperationTargetState =
  | 'pending'
  | 'running'
  | 'committed'
  | 'skipped'
  | 'failed'
  | 'cancelled'
  | 'recovery_required'

export interface WikiIngestReceipt {
  sourceId: string
  sourceFile: string
  pagesCreated: string[]
  pagesUpdated: string[]
  backlinks: { slug: string; title: string }[]
  imagesSkipped: number
  logRotated: boolean
}

export type WikiOperation = Static<typeof WikiOperationSchema>
export type WikiOperationTarget = Static<typeof WikiOperationTargetSchema>
export type StartWikiIngestInput = Static<typeof StartWikiIngestBody>
export type WikiToolReadSourceInput = Static<typeof WikiToolReadSourceBody>
export type WikiToolPutPageInput = Static<typeof WikiToolPutPageBody>
export type WikiToolCommitInput = Static<typeof WikiToolCommitBody>
export type WikiToolSubmitReportInput = Static<typeof WikiToolSubmitReportBody>

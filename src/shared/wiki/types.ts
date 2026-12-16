import type { Static } from '@sinclair/typebox'
import type {
  WikiGraphSchema,
  CreateWikiBody,
  ScanWikiIngestBody,
  WikiIngestScanSchema,
  StartWikiIngestBody,
  UpdateWikiBody,
  WikiCheckOperationSchema,
  WikiLintEditSchema,
  WikiLintFindingsPageSchema,
  WikiLintReceiptSchema,
  WikiLintReportSchema,
  StartWikiLintBody,
  WikiCheckSchema,
  WikiFindingSchema,
  WikiLanguageSchema,
  WikiListSchema,
  WikiOperationSchema,
  WikiOperationTargetSchema,
  WikiPageSchema,
  WikiAnswerSchema,
  WikiCitationViewSchema,
  WikiPageSummarySchema,
  WikiPageTypeSchema,
  WikiPagesSchema,
  WikiQueryBody,
  WikiSaveAnswerBody,
  WikiSchema,
  WikiSearchItemSchema,
  WikiSearchResultSchema,
  WikiSnapshotSchema,
  WikiSubmitAnswerBody,
  WikiToolCommitBody,
  WikiToolEditPageBody,
  WikiToolLintFindingsBody,
  WikiToolMergePagesBody,
  WikiToolCreateBody,
  WikiToolPutPageBody,
  WikiToolIngestBody,
  WikiToolLintBody,
  WikiToolQueryBody,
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
export type WikiLintEdit = Static<typeof WikiLintEditSchema>
export type WikiLintReport = Static<typeof WikiLintReportSchema>
export type WikiLintFindingsPage = Static<typeof WikiLintFindingsPageSchema>
export type StartWikiLintInput = Static<typeof StartWikiLintBody>
export type WikiLintReportKind = WikiLintReport['kind']
export type WikiLintSemanticStatus = WikiLintReport['semanticStatus']
export type WikiCheckOperation = Static<typeof WikiCheckOperationSchema>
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

/** Finding for a lint librarian. It adds what a structural edit needs. */
export interface WikiLintFinding extends WikiFinding {
  /** Hash of the page that the finding concerns, or null for a file finding. */
  baseHash: string | null
  /** Broken-link tokens in that page body, as edit ranges. */
  ranges: { start: number; end: number; text: string }[]
}

export type WikiLintReceipt = Static<typeof WikiLintReceiptSchema>

export interface WikiIngestReceipt {
  sourceId: string
  sourceFile: string
  pagesCreated: string[]
  pagesUpdated: string[]
  backlinks: { slug: string; title: string }[]
  imagesSkipped: number
  logRotated: boolean
}

export type WikiAnswer = Static<typeof WikiAnswerSchema>
export type WikiCitation = Static<typeof WikiCitationViewSchema>
export type WikiQueryInput = Static<typeof WikiQueryBody>
export type WikiToolQueryInput = Static<typeof WikiToolQueryBody>
export type WikiToolIngestInput = Static<typeof WikiToolIngestBody>
export type WikiToolLintInput = Static<typeof WikiToolLintBody>
export type WikiSaveAnswerInput = Static<typeof WikiSaveAnswerBody>
export type WikiSubmitAnswerInput = Static<typeof WikiSubmitAnswerBody>
export type WikiOperation = Static<typeof WikiOperationSchema>
export type WikiOperationTarget = Static<typeof WikiOperationTargetSchema>
export type ScanWikiIngestInput = Static<typeof ScanWikiIngestBody>
export type WikiIngestScan = Static<typeof WikiIngestScanSchema>
export type StartWikiIngestInput = Static<typeof StartWikiIngestBody>
export type WikiToolReadSourceInput = Static<typeof WikiToolReadSourceBody>
export type WikiToolEditPageInput = Static<typeof WikiToolEditPageBody>
export type WikiToolLintFindingsInput = Static<typeof WikiToolLintFindingsBody>
export type WikiToolMergePagesInput = Static<typeof WikiToolMergePagesBody>
export type WikiToolPutPageInput = Static<typeof WikiToolPutPageBody>
export type WikiToolCommitInput = Static<typeof WikiToolCommitBody>
export type WikiToolSubmitReportInput = Static<typeof WikiToolSubmitReportBody>

export type WikiGraph = Static<typeof WikiGraphSchema>

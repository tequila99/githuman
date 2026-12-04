import type { Static } from '@sinclair/typebox'
import type {
  CreateWikiBody,
  UpdateWikiBody,
  WikiCheckSchema,
  WikiFindingSchema,
  WikiLanguageSchema,
  WikiListSchema,
  WikiPageSchema,
  WikiPageSummarySchema,
  WikiPageTypeSchema,
  WikiPagesSchema,
  WikiSchema,
  WikiSearchItemSchema,
  WikiSearchResultSchema,
  WikiSnapshotSchema,
  WikiToolCreateBody,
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

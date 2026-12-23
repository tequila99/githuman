import type { Static } from '@sinclair/typebox'
import type {
  NoteRecordSchema,
  NoteIssueSchema,
  NoteMutationSchema,
  NoteGraphSchema,
  NoteDescriptorSchema,
  NoteResolutionSchema,
  NoteAssetSchema,
  NoteSchema,
  NoteEntrySchema,
  NotesIndexSchema
} from './schemas.ts'
export type Note = Static<typeof NoteSchema>
export type NoteEntry = Static<typeof NoteEntrySchema>
export type NotesIndex = Static<typeof NotesIndexSchema>

export type NoteAsset = Static<typeof NoteAssetSchema>

export type NoteRecord = Static<typeof NoteRecordSchema>
export type NoteIssue = Static<typeof NoteIssueSchema>
export type NoteMutation = Static<typeof NoteMutationSchema>
export type NoteGraph = Static<typeof NoteGraphSchema>
export type NoteDescriptor = Static<typeof NoteDescriptorSchema>
export type NoteResolution = Static<typeof NoteResolutionSchema>

export type ImportExternalAsset = Static<
  typeof import('./schemas.ts').ImportExternalAssetBody
>
export type ExternalAssetResult = Static<
  typeof import('./schemas.ts').ExternalAssetResultSchema
>
export type ExternalAssetInspection = Static<
  typeof import('./schemas.ts').ExternalAssetInspectionSchema
>

export type NotesWriterLock = Static<
  typeof import('./schemas.ts').NotesWriterLockSchema
>

export type DeleteNoteFolderResult = Static<
  typeof import('./schemas.ts').DeleteNoteFolderResultSchema
>
export type NotesBatchItem = Static<
  typeof import('./schemas.ts').NotesBatchItemSchema
>
export type NotesConflictReason = Static<
  typeof import('./schemas.ts').NotesConflictReasonSchema
>
export type NotesBatchConflict = Static<
  typeof import('./schemas.ts').NotesBatchConflictSchema
>
export type NotesMoveResult = Static<
  typeof import('./schemas.ts').NotesMoveResultSchema
>
export type NotesDeleteItemsResult = Static<
  typeof import('./schemas.ts').NotesDeleteItemsResultSchema
>
export type NotesDeleteItemsBody = Static<
  typeof import('./schemas.ts').NotesDeleteItemsBody
>
export type NotesMoveBody = Static<typeof import('./schemas.ts').NotesMoveBody>

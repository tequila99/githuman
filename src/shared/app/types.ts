import type { Static } from '@sinclair/typebox'
import type {
  AppInfoSchema,
  RepositoryReasonSchema,
  RepositoryStatusSchema
} from './schemas.ts'

export type AppInfo = Static<typeof AppInfoSchema>

export type RepositoryStatus = Static<typeof RepositoryStatusSchema>
export type RepositoryReason = Static<typeof RepositoryReasonSchema>

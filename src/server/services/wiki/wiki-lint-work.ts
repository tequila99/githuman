import { Type, type Static } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { isRecord } from '../../../shared/utils/guards.ts'
import {
  WikiFindingSchema,
  WikiLintReceiptSchema
} from '../../../shared/wiki/schemas.ts'

const WikiLintWorkSchema = Type.Object({
  analysisStartedAt: Type.String(),
  evaluatedManifest: Type.String(),
  preFindings: Type.Array(WikiFindingSchema),
  pending: Type.Optional(WikiLintReceiptSchema),
  receipt: Type.Optional(WikiLintReceiptSchema),
  /** Findings that the final level 1 check reports after the publish. */
  post: Type.Optional(Type.Array(WikiFindingSchema)),
  /** Manifest after the final check. The stale marker compares with it. */
  finalManifest: Type.Optional(Type.String())
})

/**
 * Data of a lint that must outlive a restart. It sits in the result column of
 * the operation, next to the report text of a librarian.
 */
export type WikiLintWork = Static<typeof WikiLintWorkSchema>

/** Reads the lint part of a stored result. A foreign shape gives null. */
export function lintWorkOf(result: unknown): WikiLintWork | null {
  if (!isRecord(result)) return null
  return Value.Check(WikiLintWorkSchema, result.lint) ? result.lint : null
}

/** Returns a result with the lint part replaced. Other keys stay. */
export function withLintWork(
  result: unknown,
  work: WikiLintWork
): Record<string, unknown> {
  return { ...(isRecord(result) ? result : {}), lint: work }
}

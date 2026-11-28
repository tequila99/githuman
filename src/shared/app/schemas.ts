import { TerminalCapabilitySchema } from '../terminal/schemas.ts'
import { Type } from '@sinclair/typebox'
import { Nullable } from '../utils/schemas.ts'

export const RepositoryReasonSchema = Type.Union(
  [
    Type.Literal('not_repository', {
      description: 'The launch directory has no Git repository.'
    }),
    Type.Literal('git_unavailable', {
      description: 'The git program cannot start.'
    }),
    Type.Literal('git_error', {
      description: 'Git failed, for example on dubious ownership.'
    })
  ],
  { description: 'Why the server runs without a repository.' }
)

export const RepositoryStatusSchema = Type.Object(
  {
    available: Type.Boolean({
      description: 'The server works with a Git repository.'
    }),
    reason: Nullable(RepositoryReasonSchema)
  },
  { description: 'Mode of the server: with or without a Git repository.' }
)

export const AppInfoSchema = Type.Object(
  {
    version: Type.String({
      description: 'githuman version from package.json.'
    }),
    terminal: TerminalCapabilitySchema,
    repository: RepositoryStatusSchema
  },
  { description: 'Facts about the running server.' }
)

export const HealthSchema = Type.Object(
  {
    status: Type.Literal('ok', { description: 'Always "ok".' })
  },
  { description: 'The server is up.' }
)

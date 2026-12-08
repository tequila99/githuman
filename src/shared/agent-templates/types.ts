import type { Static } from '@sinclair/typebox'
import type {
  AgentTemplateSchema,
  CreateAgentTemplateBody,
  UpdateAgentTemplateBody
} from './schemas.ts'

export type AgentTemplate = Static<typeof AgentTemplateSchema>
export type CreateAgentTemplateRequest = Static<typeof CreateAgentTemplateBody>
export type UpdateAgentTemplateRequest = Static<typeof UpdateAgentTemplateBody>

/**
 * Model and level that a session applies before ready. A chat without a
 * template gives its current values to a librarian (ADR 0157).
 */
export interface AgentModelLaunch {
  presetId: string
  modelId: string
  level: string | null
}

/**
 * What the server fixed when it accepted a start. Later edits of the template
 * do not change it. It never comes from an HTTP body.
 */
export interface AgentLaunch extends AgentModelLaunch {
  templateId: string
  templateRevision: number
}

/** How a client picks the agent of a start: a preset, or a template with the revision it saw. */
export type AgentStartChoice =
  | { presetId: string }
  | { templateId: string; templateRevision: number }

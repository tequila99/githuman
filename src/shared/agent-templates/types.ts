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
 * What the server fixed when it accepted a start. Later edits of the template
 * do not change it. It never comes from an HTTP body.
 */
export interface AgentLaunch {
  templateId: string
  templateRevision: number
  presetId: string
  modelId: string
  level: string | null
}

/** How a client picks the agent of a start: a preset, or a template with the revision it saw. */
export type AgentStartChoice =
  | { presetId: string }
  | { templateId: string; templateRevision: number }

import { Nullable } from '../utils/schemas.ts'
import { Type } from '@sinclair/typebox'
import { UUID_PATTERN_SOURCE } from '../utils/is-uuid.ts'
import type { AgentTemplateRole } from './constants.ts'
import {
  AGENT_TEMPLATE_LEVEL_MAX,
  AGENT_TEMPLATE_MODEL_MAX,
  AGENT_TEMPLATE_NAME_MAX,
  AGENT_TEMPLATE_ROLES
} from './constants.ts'

// TypeBox cannot build a union from an array. Adding a role fails this check, so the schema is not forgotten.
const SINGLE_ROLE_ONLY: AgentTemplateRole extends (typeof AGENT_TEMPLATE_ROLES)[0]
  ? true
  : never = true
void SINGLE_ROLE_ONLY

const TemplateIdSchema = Type.String({
  pattern: UUID_PATTERN_SOURCE,
  description: 'Template identifier.'
})

const RevisionSchema = Type.Integer({
  minimum: 1,
  description: 'Template revision; it grows with each change.'
})

const RolesSchema = Type.Array(
  Type.Literal(AGENT_TEMPLATE_ROLES[0], {
    description: 'Template service role alias.'
  }),
  { uniqueItems: true, description: 'Service roles assigned to the template.' }
)

// Length is checked again after trim and NFC normalization on the server.
const fields = {
  name: Type.String({
    minLength: 1,
    maxLength: AGENT_TEMPLATE_NAME_MAX * 2,
    description: `Template name, at most ${AGENT_TEMPLATE_NAME_MAX} characters after trim. Names that differ only in case are the same name.`
  }),
  presetId: Type.String({
    minLength: 1,
    maxLength: 128,
    description: 'Agent preset from GET /api/agent/presets.'
  }),
  modelId: Type.String({
    minLength: 1,
    maxLength: AGENT_TEMPLATE_MODEL_MAX,
    description: 'Exact model value that the agent lists.'
  }),
  roles: Type.Optional(RolesSchema),
  isDefaultValidator: Type.Optional(
    Type.Boolean({
      description:
        'Use this template as the default artifact validator. Omitted on update keeps its current value. Must not contradict roles when both are sent.'
    })
  ),
  level: Nullable(
    Type.String({
      minLength: 1,
      maxLength: AGENT_TEMPLATE_LEVEL_MAX,
      description:
        'Reasoning level value, or null to launch a model without levels.'
    })
  )
}

export const AgentTemplateSchema = Type.Object(
  {
    id: TemplateIdSchema,
    revision: RevisionSchema,
    name: Type.String({ description: 'Template name as the user typed it.' }),
    presetId: Type.String({ description: 'Agent preset of the template.' }),
    modelId: Type.String({ description: 'Exact model value.' }),
    level: Nullable(
      Type.String({
        description:
          'Reasoning level value, or null for a model without levels.'
      })
    ),
    roles: RolesSchema,
    isDefaultValidator: Type.Boolean({
      description:
        'Whether artifact validation initially selects this template.'
    }),
    createdAt: Type.String({ description: 'Creation time, ISO 8601.' }),
    updatedAt: Type.String({ description: 'Last change time, ISO 8601.' })
  },
  { description: 'A saved launch template of this repository.' }
)

export const AgentTemplateListSchema = Type.Array(AgentTemplateSchema, {
  description: 'Active templates, oldest first.'
})

export const AgentTemplateParams = Type.Object({ id: TemplateIdSchema })

export const CreateAgentTemplateBody = Type.Object(fields, {
  additionalProperties: false,
  description: 'A new launch template.'
})

export const UpdateAgentTemplateBody = Type.Object(
  { ...fields, expectedRevision: RevisionSchema },
  {
    additionalProperties: false,
    description: 'New values of a template. The revision must match.'
  }
)

export const DeleteAgentTemplateQuery = Type.Object(
  {
    expectedRevision: Type.Integer({
      minimum: 1,
      description: 'Revision that the user saw.'
    }),
    replacementId: Type.Optional(TemplateIdSchema),
    replacementRevision: Type.Optional(
      Type.Integer({
        minimum: 1,
        description: 'Revision of the replacement validator shown to the user.'
      })
    )
  },
  {
    additionalProperties: false,
    description:
      'Revision check and optional replacement of the default validator.'
  }
)

/** Shared by the chat and transition start bodies. */
export const templateChoiceFields = {
  templateId: Type.Optional(TemplateIdSchema),
  templateRevision: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        'Revision of the template that the user saw. Required with templateId.'
    })
  )
}

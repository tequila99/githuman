import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import type { FastifyInstance } from 'fastify'
import type { TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import { AgentTemplateInputError } from '../errors/agents.ts'
import {
  AgentTemplateListSchema,
  AgentTemplateParams,
  AgentTemplateSchema,
  CreateAgentTemplateBody,
  DeleteAgentTemplateQuery,
  UpdateAgentTemplateBody
} from '../../shared/agent-templates/schemas.ts'
import {
  ApiErrorSchema,
  ERROR_RESPONSES,
  NoContentSchema
} from '../../shared/http/schemas.ts'
import {
  AgentCapabilitiesParams,
  AgentCapabilitiesSchema
} from '../../shared/agent-capabilities/schemas.ts'
import type { AgentCapabilitiesService } from '../services/agent-capabilities.service.ts'
import { requireLocalOrigin } from '../hooks/agents/local-origin.ts'
import type { AgentTemplateService } from '../services/agent-template.service.ts'

// OpenAPI group of these routes.
const TAGS = ['agent']

// The spec shows the local-origin guard on each operation, not only on the tag.
const TEMPLATE_ERROR_RESPONSES = {
  ...ERROR_RESPONSES,
  403: {
    ...ApiErrorSchema,
    description: 'Host or Origin of the request is not local.'
  }
}

// Keep explicit null distinct from empty strings and other coerced scalar values.
// Name the first failing field: a bare 400 leaves the client guessing.
function validateTemplateInput(schema: TSchema) {
  return (data: unknown) => {
    if (Value.Check(schema, data)) return { value: data }
    const [first] = Value.Errors(schema, data)
    const detail = first ? ` ${first.path || '/'}: ${first.message}` : ''
    return {
      error: new AgentTemplateInputError(
        `Invalid launch template input.${detail}`
      )
    }
  }
}

export interface AgentTemplateRoutesOptions {
  templates: AgentTemplateService
  capabilities: AgentCapabilitiesService
}

/**
 * Launch templates (ADR 0136). They hold no command or environment, so the
 * access rule is the one of the other agent routes: this machine or a trusted device.
 */
export async function agentTemplateRoutes(
  app: FastifyInstance,
  opts: AgentTemplateRoutesOptions
): Promise<void> {
  const { templates, capabilities } = opts
  const typedApp = app.withTypeProvider<TypeBoxTypeProvider>()

  app.addHook('onRequest', requireLocalOrigin)

  typedApp.get(
    '/api/agent/templates',
    {
      schema: {
        tags: TAGS,
        summary: 'List launch templates',
        response: { 200: AgentTemplateListSchema, ...TEMPLATE_ERROR_RESPONSES }
      }
    },
    async () => templates.list()
  )

  typedApp.post(
    '/api/agent/templates',
    {
      validatorCompiler: () => validateTemplateInput(CreateAgentTemplateBody),
      schema: {
        tags: TAGS,
        summary: 'Create a launch template',
        body: CreateAgentTemplateBody,
        response: {
          201: AgentTemplateSchema,
          ...TEMPLATE_ERROR_RESPONSES
        }
      }
    },
    async (request, reply) => {
      reply.code(201)
      return templates.create(request.body)
    }
  )

  typedApp.put(
    '/api/agent/templates/:id',
    {
      validatorCompiler: ({ httpPart }) =>
        validateTemplateInput(
          httpPart === 'params' ? AgentTemplateParams : UpdateAgentTemplateBody
        ),
      schema: {
        tags: TAGS,
        summary: 'Change a launch template',
        params: AgentTemplateParams,
        body: UpdateAgentTemplateBody,
        response: { 200: AgentTemplateSchema, ...TEMPLATE_ERROR_RESPONSES }
      }
    },
    async request => {
      const { expectedRevision, ...values } = request.body
      return templates.update(request.params.id, expectedRevision, values)
    }
  )

  typedApp.delete(
    '/api/agent/templates/:id',
    {
      schema: {
        tags: TAGS,
        summary: 'Delete a launch template',
        description:
          'The template disappears from the lists and its name is free again. Agents that already started keep their settings.',
        params: AgentTemplateParams,
        querystring: DeleteAgentTemplateQuery,
        response: { 204: NoContentSchema, ...TEMPLATE_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const { expectedRevision, replacementId, replacementRevision } =
        request.query
      templates.remove(
        request.params.id,
        expectedRevision,
        replacementId,
        replacementRevision
      )
      return reply.code(204).send(null)
    }
  )

  typedApp.get(
    '/api/agent/presets/:id/capabilities',
    {
      schema: {
        tags: TAGS,
        summary: 'Read the models and levels that an agent listed',
        description:
          'Answers from what earlier sessions of the agent showed. It starts no agent.',
        params: AgentCapabilitiesParams,
        response: {
          200: AgentCapabilitiesSchema,
          ...TEMPLATE_ERROR_RESPONSES
        }
      }
    },
    async request => capabilities.get(request.params.id)
  )

  typedApp.post(
    '/api/agent/presets/:id/capabilities/refresh',
    {
      schema: {
        tags: TAGS,
        summary: 'Start the agent and read its models and levels again',
        description:
          'Starts a short-lived agent session, reads the levels of each model and closes it. It can take a minute.',
        params: AgentCapabilitiesParams,
        response: {
          200: AgentCapabilitiesSchema,
          ...TEMPLATE_ERROR_RESPONSES
        }
      }
    },
    async request => capabilities.refresh(request.params.id)
  )
}

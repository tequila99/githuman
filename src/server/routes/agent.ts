import type { ArtifactStorageService } from '../services/artifact-storage.service.ts'
import type { WakeScheduler } from '../services/agent/wake-scheduler.ts'
import type { NotesService } from '../services/notes.service.ts'
import type { DeviceConnections } from '../services/device-connections.ts'
import { BadRequestError, NotFoundError } from '../errors/http.ts'
import type { AgentTemplateService } from '../services/agent-template.service.ts'
import { Type } from '@sinclair/typebox'
import {
  SessionParams,
  ChainStopBody,
  PermissionParams,
  CreateSessionBody,
  AutoApproveBody,
  RenameSessionBody,
  FileSearchQuery,
  PromptBody,
  PermissionBody,
  ConfigBody,
  AgentPresetInfoSchema,
  AgentSessionInfoSchema,
  AgentFileSearchResponseSchema,
  AgentEventsHeaders,
  AgentStreamSchema
} from '../../shared/agents/schemas.ts'
import {
  ApiErrorSchema,
  ERROR_RESPONSES,
  NoContentSchema
} from '../../shared/http/schemas.ts'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import type { FastifyInstance } from 'fastify'
import type { DatabaseSync } from 'node:sqlite'
import type { EventBus } from '../event-bus.ts'
import { buildPromptBlocks } from '../services/agent/context-builder.ts'
import {
  MAX_ATTACHMENT_BYTES,
  DEFAULT_FILE_SEARCH_LIMIT
} from '../../shared/agents/constants.ts'
import type { RepositoryState } from '../services/repository-state.ts'
import { createFileIndex } from '../services/agent/file-index.ts'
import { safeSend } from '../utils/sse.ts'
import { agentStartChoiceIssue } from '../utils/agent-start-choice.ts'
import { requireLocalOrigin } from '../hooks/agents/local-origin.ts'
import type { AgentLimitsService } from '../services/agent/agent-limits.service.ts'
import { AgentLimitsSchema } from '../../shared/agent-limits/schemas.ts'
import type { AgentSessionRegistry } from '../services/agent/session-registry.ts'
import { findReviewById } from '../repositories/review.repo.ts'

/** Room for a handful of max-size base64 attachments; the schema caps each one. */
const PROMPT_BODY_LIMIT =
  5 * Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 1024 * 1024

// OpenAPI group of these routes.
const TAGS = ['agent']

// The spec shows the local-origin guard on each operation, not only on the tag.
const AGENT_ERROR_RESPONSES = {
  ...ERROR_RESPONSES,
  403: {
    ...ApiErrorSchema,
    description: 'Host or Origin of the request is not local.'
  }
}

export interface AgentRoutesOptions {
  limits?: AgentLimitsService
  wake?: WakeScheduler
  notes?: NotesService
  artifacts?: ArtifactStorageService
  registry: AgentSessionRegistry
  /** Resolves a template choice of a new chat (ADR 0136). */
  templates?: AgentTemplateService
  db: DatabaseSync
  repositoryPath: string
  state?: RepositoryState
  /** Tells the file search when its cached file list went stale. */
  eventBus: EventBus
  /** Revoke and expiry close the agent stream of a device (ADR 0079). */
  connections: DeviceConnections
}

export async function agentRoutes(
  app: FastifyInstance,
  opts: AgentRoutesOptions
): Promise<void> {
  const {
    registry,
    templates,
    db,
    repositoryPath,
    eventBus,
    connections,
    state
  } = opts
  const typedApp = app.withTypeProvider<TypeBoxTypeProvider>()
  const fileIndex = createFileIndex(repositoryPath, eventBus, state)

  app.addHook('onRequest', requireLocalOrigin)
  app.addHook('onClose', async () => {
    registry.closeAll()
    opts.limits?.close()
    fileIndex.close()
  })

  typedApp.get(
    '/api/agent/presets',
    {
      schema: {
        tags: TAGS,
        summary: 'List agent presets',
        response: {
          200: Type.Array(AgentPresetInfoSchema, {
            description: 'Presets from the config.'
          }),
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async () => registry.listPresets()
  )

  typedApp.get(
    '/api/agent/limits',
    {
      schema: {
        tags: TAGS,
        summary: 'List subscription limits of the running agents',
        description:
          'Has an entry only for an agent that reports limits and has an open session. The agent-limits:changed event announces a new answer.',
        response: {
          200: Type.Array(AgentLimitsSchema, {
            description: 'One entry for each agent.'
          }),
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async () => opts.limits?.list() ?? []
  )

  typedApp.get(
    '/api/agent/sessions',
    {
      schema: {
        tags: TAGS,
        summary: 'List chat sessions',
        response: {
          200: Type.Array(AgentSessionInfoSchema, {
            description: 'Open and closed sessions.'
          }),
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async () => registry.list()
  )

  typedApp.post(
    '/api/agent/sessions',
    {
      schema: {
        tags: TAGS,
        summary: 'Start a chat session',
        body: CreateSessionBody,
        response: {
          201: {
            ...AgentSessionInfoSchema,
            description: 'The session. The agent starts in the background.'
          },
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async (request, reply) => {
      const { presetId, templateId, templateRevision, reviewId, name } =
        request.body
      if (reviewId !== undefined && !findReviewById(db, reviewId)) {
        throw new NotFoundError(`Review ${reviewId} not found`)
      }
      const issue = agentStartChoiceIssue(request.body)
      if (issue === 'exclusive') {
        throw new BadRequestError('Give either presetId or templateId.')
      }
      if (issue === 'missingRevision') {
        throw new BadRequestError('templateId needs templateRevision.')
      }
      if (issue === 'missingTemplate') {
        throw new BadRequestError('templateRevision needs templateId.')
      }
      // The server fixes the launch here; later edits of the template do not change it.
      const launch =
        templateId !== undefined && templateRevision !== undefined
          ? templates?.resolve(templateId, templateRevision)
          : undefined
      const startPresetId = launch?.presetId ?? presetId
      if (startPresetId === undefined) {
        throw new BadRequestError('Templates are not available.')
      }

      // The agent starts in the background; failure shows up as a closed session.
      const deviceId =
        request.access?.device.status === 'device'
          ? request.access.device.device.id
          : undefined
      const session = registry.create(
        startPresetId,
        reviewId ?? null,
        name,
        deviceId,
        undefined,
        undefined,
        launch
      )
      reply.code(201)
      return session.info()
    }
  )

  typedApp.get(
    '/api/agent/sessions/:id',
    {
      schema: {
        tags: TAGS,
        summary: 'Get a chat session',
        params: SessionParams,
        response: { 200: AgentSessionInfoSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async request => {
      const session = registry.get(request.params.id)
      if (!session) {
        throw new NotFoundError('Session not found')
      }
      return session.info()
    }
  )

  typedApp.patch(
    '/api/agent/sessions/:id',
    {
      schema: {
        tags: TAGS,
        summary: 'Rename a chat session',
        description:
          'A name that another session has gets a " (n)" suffix. Service sessions cannot be renamed.',
        params: SessionParams,
        body: RenameSessionBody,
        response: { 200: AgentSessionInfoSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async request => {
      const info = registry.rename(request.params.id, request.body.name)
      if (!info) {
        throw new NotFoundError('Session not found')
      }
      return info
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/clear',
    {
      schema: {
        tags: TAGS,
        summary: 'Clear a chat session',
        description:
          'Starts a new agent context in the same chat (ADR 0163). The transcript is emptied with a clear event. 409 when the agent answers, a request waits or the session is a service session.',
        params: SessionParams,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      if (!registry.clear(request.params.id)) {
        throw new NotFoundError('Session not found')
      }
      return reply.code(204).send(null)
    }
  )

  typedApp.delete(
    '/api/agent/sessions/:id',
    {
      schema: {
        tags: TAGS,
        summary: 'Close a chat session and stop its agent',
        params: SessionParams,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      if (!registry.close(request.params.id)) {
        throw new NotFoundError('Session not found')
      }
      return reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/prompt',
    {
      schema: {
        tags: TAGS,
        summary: 'Send a message to the agent',
        description:
          'The answer comes over GET /api/agent/events. 202 means the session took the message.',
        params: SessionParams,
        body: PromptBody,
        response: {
          // No content type: the answer has no body, as before the schema.
          202: { description: 'The session took the message. No body.' },
          ...AGENT_ERROR_RESPONSES
        }
      },
      bodyLimit: PROMPT_BODY_LIMIT
    },
    async (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session) {
        throw new NotFoundError('Session not found')
      }

      session.validateUiActions(request.body.context)
      const release = session.reserveUserPrompt()
      try {
        const blocks = await buildPromptBlocks(request.body, {
          notes: opts.notes,
          artifacts: opts.artifacts,
          db,
          repositoryPath,
          embeddedContext: session.supportsEmbeddedContext,
          image: session.supportsImages,
          uiSurfaceTitle: id => session.uiSurfaceTitle(id),
          attachmentDir: session.attachmentDir
        })
        session.prompt(blocks, request.body)
      } finally {
        release()
        opts.wake?.schedule(session.id)
      }

      return reply.code(202).send()
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/inbox/deliver',
    {
      schema: {
        tags: TAGS,
        summary: 'Resume automatic inbox delivery',
        params: SessionParams,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session?.busVisible || !opts.wake) {
        throw new NotFoundError('Inbox not found')
      }
      session.assertWritable()
      session.setBusWakeState(false)
      opts.wake.schedule(session.id)
      reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/inbox/chain-stop',
    {
      schema: {
        tags: TAGS,
        summary: 'Answer a chain stop request',
        params: SessionParams,
        body: ChainStopBody,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session?.busVisible || !opts.wake) {
        throw new NotFoundError('Inbox not found')
      }
      session.assertWritable()
      if (
        !opts.wake.answer(session, request.body.chainId, request.body.resume)
      ) {
        throw new NotFoundError('Chain stop not found')
      }
      reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/cancel',
    {
      schema: {
        tags: TAGS,
        summary: 'Cancel the current turn',
        params: SessionParams,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session) {
        throw new NotFoundError('Session not found')
      }
      await session.cancel()
      return reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/permissions/:requestId',
    {
      schema: {
        tags: TAGS,
        summary: 'Answer a permission request',
        params: PermissionParams,
        body: PermissionBody,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const session = registry.get(request.params.id)
      if (
        !session?.answerPermission(
          request.params.requestId,
          request.body.optionId
        )
      ) {
        throw new NotFoundError('No such pending permission request')
      }
      return reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/config',
    {
      schema: {
        tags: TAGS,
        summary: 'Change an agent setting',
        params: SessionParams,
        body: ConfigBody,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session) {
        throw new NotFoundError('Session not found')
      }

      await session.setConfig(request.body.configId, request.body.value)

      return reply.code(204).send(null)
    }
  )

  typedApp.post(
    '/api/agent/sessions/:id/auto-approve',
    {
      schema: {
        tags: TAGS,
        summary: 'Switch auto-approve of a session',
        params: SessionParams,
        body: AutoApproveBody,
        response: { 204: NoContentSchema, ...AGENT_ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const session = registry.get(request.params.id)
      if (!session) {
        throw new NotFoundError('Session not found')
      }

      session.setAutoApprove(request.body.enabled)

      return reply.code(204).send(null)
    }
  )

  typedApp.get(
    '/api/agent/files',
    {
      schema: {
        tags: TAGS,
        summary: 'Find repository files and directories for the context picker',
        querystring: FileSearchQuery,
        response: {
          200: AgentFileSearchResponseSchema,
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async request => ({
      paths: await fileIndex.search(
        request.query.q ?? '',
        request.query.limit ?? DEFAULT_FILE_SEARCH_LIMIT
      )
    })
  )

  // One stream for every chat (ADR 0024): browsers allow ~6 connections per
  // origin over HTTP/1.1, so a stream per session would starve the page's own
  // requests. Event ids are shared across sessions, so `Last-Event-ID` works.
  typedApp.get(
    '/api/agent/events',
    {
      sse: true,
      schema: {
        tags: TAGS,
        summary: 'Stream of all chat sessions',
        headers: AgentEventsHeaders,
        response: {
          200: {
            description: 'An SSE stream that stays open.',
            content: { 'text/event-stream': { schema: AgentStreamSchema } }
          },
          ...AGENT_ERROR_RESPONSES
        }
      }
    },
    async (request, reply) => {
      const lastEventId = Number(request.headers['last-event-id'])
      reply.sse.keepAlive()
      // Flushes the headers: with no session yet nothing else would be sent, and
      // the browser would not consider the stream open.
      await reply.sse.send({ event: 'connected', data: {} })
      // The client can leave during the await. `onClose` callbacks run once, so
      // one added after the close would never run and the listener would leak.
      if (!reply.sse.isConnected) {
        return
      }
      // No `await` between this check of the device and the subscription.
      const release = connections.track(request, () => reply.sse.close())
      if (!release) {
        return
      }
      const unsubscribe = registry.subscribe(
        message => {
          if (!registry.isClientMessage(message)) {
            return
          }
          if (message.type === 'event') {
            safeSend(reply.sse, {
              id: String(message.envelope.id),
              event: 'agent',
              data: message.envelope
            })
          } else if (message.type === 'artifact-actions') {
            safeSend(reply.sse, { event: 'artifact-actions', data: {} })
          } else if (message.type === 'gap') {
            safeSend(reply.sse, {
              event: 'gap',
              data: { sessionId: message.sessionId }
            })
          } else if (message.type === 'state') {
            safeSend(reply.sse, { event: 'state', data: message.state })
          } else {
            safeSend(reply.sse, { event: 'sessions', data: {} })
          }
        },
        Number.isInteger(lastEventId) ? lastEventId : 0
      )
      // The replay can close a stream whose queue is full. `onClose` callbacks
      // have run then, so the listener is removed here.
      if (!reply.sse.isConnected) {
        unsubscribe()
        release()
        return
      }
      reply.sse.onClose(() => {
        unsubscribe()
        release()
      })
    }
  )
}

import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { ERROR_RESPONSES } from '../../shared/http/schemas.ts'
import { requireNotesOrigin } from '../hooks/notes/same-origin.ts'
import type { RequestAccess } from '../hooks/access/require-access.ts'
import {
  ScanWikiIngestBody,
  WikiIngestScanSchema,
  StartWikiIngestBody,
  StartWikiLintBody,
  WikiOperationChoiceBody,
  WikiOperationParams,
  WikiOperationSchema,
  WikiOperationsQuery,
  WikiOperationsSchema,
  WikiOperationTargetsBody,
  WikiQueryBody,
  WikiSaveAnswerBody,
  WikiTranscriptSchema
} from '../../shared/wiki/schemas.ts'
import type {
  WikiOperationsService,
  WikiRequester
} from '../services/wiki/wiki-operations.service.ts'

/** A trusted device owns its operations; a local request has no device. */
function requesterOf(access: RequestAccess | null): WikiRequester {
  return access?.device.status === 'device'
    ? { deviceId: access.device.device.id }
    : {}
}

/** Ingest operations of the wiki page and the librarian dialogs (ADR 0151). */
export async function wikiOperationRoutes(
  app: FastifyInstance,
  { service }: { service: WikiOperationsService }
): Promise<void> {
  const typed = app.withTypeProvider<TypeBoxTypeProvider>()
  app.addHook('onRequest', requireNotesOrigin)
  typed.post(
    '/api/wiki/ingest/scan',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Scan a notes folder for sources missing from a wiki',
        body: ScanWikiIngestBody,
        response: { 200: WikiIngestScanSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.scan(request.body)
  )
  typed.get(
    '/api/wiki/operations',
    {
      schema: {
        tags: ['wiki'],
        summary: 'List wiki operations',
        querystring: WikiOperationsQuery,
        response: { 200: WikiOperationsSchema, ...ERROR_RESPONSES }
      }
    },
    async request => ({
      operations: await service.list(request.query.active)
    })
  )
  typed.post(
    '/api/wiki/operations',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Start a note ingest',
        body: StartWikiIngestBody,
        response: { 201: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const operation = await service.start(
        request.body,
        requesterOf(request.access)
      )
      reply.code(201)
      return operation
    }
  )
  typed.post(
    '/api/wiki/lint',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Start a full lint of one wiki',
        body: StartWikiLintBody,
        response: { 201: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const operation = await service.startLint(
        request.body,
        requesterOf(request.access)
      )
      reply.code(201)
      return operation
    }
  )
  typed.post(
    '/api/wiki/queries',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Ask the wiki librarian',
        body: WikiQueryBody,
        response: { 201: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const operation = await service.startQuery(
        request.body,
        requesterOf(request.access)
      )
      reply.code(201)
      return operation
    }
  )
  typed.post(
    '/api/wiki/operations/:id/save',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Save a query answer to wikis',
        params: WikiOperationParams,
        body: WikiSaveAnswerBody,
        response: { 201: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const operation = await service.saveAnswer(
        request.params.id,
        request.body,
        requesterOf(request.access)
      )
      reply.code(201)
      return operation
    }
  )
  typed.get(
    '/api/wiki/operations/:id',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read one wiki operation',
        params: WikiOperationParams,
        response: { 200: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.get(request.params.id)
  )
  typed.post(
    '/api/wiki/operations/:id/choice',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Choose the librarian of an ingest',
        params: WikiOperationParams,
        body: WikiOperationChoiceBody,
        response: { 200: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.choose(request.params.id, request.body.choice)
  )
  typed.post(
    '/api/wiki/operations/:id/targets',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Confirm ingest targets',
        params: WikiOperationParams,
        body: WikiOperationTargetsBody,
        response: { 200: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.confirmTargets(request.params.id, request.body)
  )
  typed.post(
    '/api/wiki/operations/:id/cancel',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Cancel a wiki operation',
        params: WikiOperationParams,
        response: { 200: WikiOperationSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.cancel(request.params.id)
  )
  typed.get(
    '/api/wiki/operations/:id/transcript',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read the librarian progress',
        params: WikiOperationParams,
        response: { 200: WikiTranscriptSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.transcript(request.params.id)
  )
}

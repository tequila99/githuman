import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { ERROR_RESPONSES, NoContentSchema } from '../../shared/http/schemas.ts'
import {
  CreateWikiBody,
  DeleteWikiQuery,
  UpdateWikiBody,
  WikiListQuery,
  WikiListSchema,
  WikiPageParams,
  WikiPageSchema,
  WikiGraphSchema,
  WikiPagesSchema,
  StartWikiCheckBody,
  WikiLintFindingsPageSchema,
  WikiLintFindingsQuery,
  WikiLintReportSchema,
  WikiCheckOperationSchema,
  WikiCheckParams,
  WikiParams,
  WikiSchema,
  WikiSearchQuery,
  WikiSearchResultSchema,
  WikiSnapshotParams,
  WikiSnapshotSchema
} from '../../shared/wiki/schemas.ts'
import { isUuid } from '../../shared/utils/is-uuid.ts'
import { requireNotesOrigin } from '../hooks/notes/same-origin.ts'
import { WikiInputError } from '../errors/wiki.ts'
import type { WikiService } from '../services/wiki/wiki.service.ts'
import type { WikiChecksService } from '../services/wiki/wiki-checks.service.ts'

// The global access hook admits local requests and trusted devices (ADR 0079).
// Like notes, wiki routes also reject a foreign Origin on reads.
export async function wikiRoutes(
  app: FastifyInstance,
  { service, checks }: { service: WikiService; checks: WikiChecksService }
): Promise<void> {
  const typed = app.withTypeProvider<TypeBoxTypeProvider>()
  app.addHook('onRequest', requireNotesOrigin)
  typed.get(
    '/api/wiki',
    {
      schema: {
        tags: ['wiki'],
        summary: 'List wikis',
        response: { 200: WikiListSchema, ...ERROR_RESPONSES }
      }
    },
    () => service.list()
  )
  typed.post(
    '/api/wiki',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Create a wiki',
        body: CreateWikiBody,
        response: { 201: WikiSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      const wiki = await service.create(request.body, 'user')
      reply.code(201)
      return wiki
    }
  )
  typed.get(
    '/api/wiki/search',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Search pages of every wiki or of the selected wikis',
        querystring: WikiSearchQuery,
        response: { 200: WikiSearchResultSchema, ...ERROR_RESPONSES }
      }
    },
    request => {
      const { q, wikiIds, limit, cursor } = request.query
      const ids = wikiIds ? wikiIds.split(',').filter(Boolean) : null
      if (ids?.some(id => !isUuid(id))) {
        throw new WikiInputError('wikiIds must be comma-separated UUIDs.')
      }
      return service.search(q, ids, limit, cursor)
    }
  )
  typed.get(
    '/api/wiki/:wikiId',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read wiki metadata',
        params: WikiParams,
        response: { 200: WikiSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.get(request.params.wikiId)
  )
  typed.patch(
    '/api/wiki/:wikiId',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Change wiki metadata',
        params: WikiParams,
        body: UpdateWikiBody,
        response: { 200: WikiSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.update(request.params.wikiId, request.body, 'user')
  )
  typed.delete(
    '/api/wiki/:wikiId',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Delete a wiki and its directory',
        params: WikiParams,
        querystring: DeleteWikiQuery,
        response: { 204: NoContentSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      await service.delete(
        request.params.wikiId,
        request.query.confirmName,
        request.query.expectedRevision
      )
      reply.code(204).send(null)
    }
  )
  typed.get(
    '/api/wiki/:wikiId/graph',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read compact wiki graph data',
        params: WikiParams,
        response: { 200: WikiGraphSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.graph(request.params.wikiId)
  )
  typed.get(
    '/api/wiki/:wikiId/pages',
    {
      schema: {
        tags: ['wiki'],
        summary: 'List pages of a wiki',
        params: WikiParams,
        querystring: WikiListQuery,
        response: { 200: WikiPagesSchema, ...ERROR_RESPONSES }
      }
    },
    request =>
      service.pages(
        request.params.wikiId,
        request.query.limit,
        request.query.cursor
      )
  )
  typed.get(
    '/api/wiki/:wikiId/pages/:slug',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read a page with links and backlinks',
        params: WikiPageParams,
        response: { 200: WikiPageSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.page(request.params.wikiId, request.params.slug)
  )
  typed.get(
    '/api/wiki/:wikiId/raw/:file',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read a note snapshot',
        params: WikiSnapshotParams,
        response: { 200: WikiSnapshotSchema, ...ERROR_RESPONSES }
      }
    },
    request => service.snapshot(request.params.wikiId, request.params.file)
  )
  typed.post(
    '/api/wiki/:wikiId/check',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Start a structure check',
        params: WikiParams,
        body: StartWikiCheckBody,
        response: { 202: WikiCheckOperationSchema, ...ERROR_RESPONSES }
      }
    },
    async (request, reply) => {
      reply.code(202)
      return checks.start(request.params.wikiId, request.body.requestId)
    }
  )
  typed.get(
    '/api/wiki/:wikiId/check/:operationId',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read a structure check',
        params: WikiCheckParams,
        response: { 200: WikiCheckOperationSchema, ...ERROR_RESPONSES }
      }
    },
    request => checks.get(request.params.wikiId, request.params.operationId)
  )
  typed.get(
    '/api/wiki/:wikiId/lint-report',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read the last lint report',
        params: WikiParams,
        response: { 200: WikiLintReportSchema, ...ERROR_RESPONSES }
      }
    },
    request => checks.report(request.params.wikiId)
  )
  typed.get(
    '/api/wiki/:wikiId/lint-report/findings',
    {
      schema: {
        tags: ['wiki'],
        summary: 'Read findings of the last lint report',
        params: WikiParams,
        querystring: WikiLintFindingsQuery,
        response: { 200: WikiLintFindingsPageSchema, ...ERROR_RESPONSES }
      }
    },
    request =>
      checks.reportFindings(
        request.params.wikiId,
        request.query.phase,
        request.query.offset,
        request.query.limit
      )
  )
}

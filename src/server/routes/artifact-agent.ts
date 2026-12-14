import { A2UI_AGENT_INSTRUCTIONS } from '../../shared/a2ui/agent-instructions.ts'
import { isRecord } from '../../shared/utils/guards.ts'
import {
  BusMessageSchema,
  BusMessageParamsSchema
} from '../../shared/bus/schemas.ts'
import type { BusService } from '../services/bus.service.ts'
import { artifactSessionId } from '../services/artifact-lifecycle.service.ts'
import type { FastifyInstance } from 'fastify'
import type { Static, TSchema } from '@sinclair/typebox'
import { Value } from '@sinclair/typebox/value'
import {
  ArtifactToolSchemas,
  ArtifactBridgeBody,
  ArtifactBridgeParams,
  ArtifactBridgeResponse
} from '../../shared/artifact-tools/schemas.ts'
import {
  ARTIFACT_BRIDGE_ROUTE,
  ARTIFACT_BRIDGE_BODY_LIMIT
} from '../../shared/artifacts/mcp-constants.ts'
import { ERROR_RESPONSES } from '../../shared/http/schemas.ts'
import { ArtifactInputError } from '../errors/artifacts.ts'
import { ForbiddenError } from '../errors/http.ts'
import type { ArtifactStorageService } from '../services/artifact-storage.service.ts'
import type { AgentSessionRegistry } from '../services/agent/session-registry.ts'
import type { ArtifactActor } from '../../shared/artifacts/types.ts'
import type { WikiService } from '../services/wiki/wiki.service.ts'
import type { WikiOperationsService } from '../services/wiki/wiki-operations.service.ts'

function checked<T extends TSchema>(
  schema: T,
  run: (input: Static<T>, actor: ArtifactActor) => unknown
) {
  return (input: unknown, actor: ArtifactActor) => {
    if (!Value.Check(schema, input)) {
      throw new ArtifactInputError('Invalid artifact tool parameters.')
    }
    return run(input, actor)
  }
}

export async function artifactAgentRoutes(
  app: FastifyInstance,
  {
    storage,
    registry,
    bus,
    wiki,
    wikiOperations
  }: {
    storage: ArtifactStorageService
    registry: AgentSessionRegistry
    bus: BusService
    wiki: WikiService
    wikiOperations: WikiOperationsService
  }
): Promise<void> {
  // Server sessions (validators, librarians) have a kind; only ordinary chats change the catalog.
  const assertChat = (actor: ArtifactActor) => {
    if (registry.get(actor.id)?.kind !== undefined) {
      throw new ForbiddenError(
        'Only an ordinary chat can change the wiki catalog.'
      )
    }
  }
  app.get<{ Params: { id: string } }>(
    '/api/agent/bus/messages/:id',
    {
      schema: {
        tags: ['agents'],
        summary: 'Read a bus body for the chat feed',
        params: BusMessageParamsSchema,
        response: {
          200: BusMessageSchema,
          403: ERROR_RESPONSES['4xx'],
          ...ERROR_RESPONSES
        }
      }
    },
    request => bus.getForUi(request.params.id)
  )
  const operations = new Map<
    string,
    (input: unknown, actor: ArtifactActor) => unknown
  >([
    [
      'ui.catalog',
      checked(ArtifactToolSchemas['ui.catalog'], (_p, a) => {
        const session = registry.get(a.id)
        if (!session) throw new ForbiddenError('Session unavailable.')
        session.assertUi(false)
        return { instructions: A2UI_AGENT_INSTRUCTIONS }
      })
    ],
    [
      'bus.list',
      checked(ArtifactToolSchemas['bus.list'], (_p, a) => bus.list(a.id))
    ],
    [
      'bus.send',
      checked(ArtifactToolSchemas['bus.send'], (p, a) => bus.send(a.id, p))
    ],
    [
      'bus.ask',
      checked(ArtifactToolSchemas['bus.ask'], (p, a) => bus.ask(a.id, p))
    ],
    [
      'bus.reply',
      checked(ArtifactToolSchemas['bus.reply'], (p, a) => bus.reply(a.id, p))
    ],
    [
      'bus.inbox_pending',
      checked(ArtifactToolSchemas['bus.inbox_pending'], (_p, a) =>
        bus.pending(a.id)
      )
    ],
    [
      'bus.inbox_read',
      checked(ArtifactToolSchemas['bus.inbox_read'], (p, a) =>
        bus.read(a.id, p.id)
      )
    ],
    [
      'artifacts.search',
      checked(ArtifactToolSchemas['artifacts.search'], p =>
        storage.search.search(p)
      )
    ],
    [
      'change_sets.preview',
      checked(ArtifactToolSchemas['change_sets.preview'], p =>
        storage.graph.previewChangeSet(p)
      )
    ],
    [
      'change_sets.propose',
      checked(ArtifactToolSchemas['change_sets.propose'], (p, a) =>
        storage.lifecycle.propose(p, a)
      )
    ],
    [
      'change_sets.get',
      checked(ArtifactToolSchemas['change_sets.get'], p =>
        storage.lifecycle.get(p.id)
      )
    ],
    [
      'change_sets.commit',
      checked(ArtifactToolSchemas['change_sets.commit'], ({ id, ...p }, a) =>
        storage.lifecycle.commit(id, p, a)
      )
    ],
    [
      'validations.prepare',
      checked(ArtifactToolSchemas['validations.prepare'], (p, a) =>
        storage.lifecycle.jobs.get(
          storage.lifecycle.prepare(p.changeSetId, p.version, a.id).id
        )
      )
    ],
    [
      'validations.start',
      checked(ArtifactToolSchemas['validations.start'], (p, a) =>
        storage.lifecycle.jobs.requestStart(
          p.id,
          artifactSessionId(a),
          p.presetId
        )
      )
    ],
    [
      'validations.report',
      checked(ArtifactToolSchemas['validations.report'], (p, a) => {
        const result = storage.lifecycle.jobs.report(p.id, p.offset)
        storage.lifecycle.jobs.observe(p.id, a.id)
        return result
      })
    ],
    [
      'validations.report_text',
      checked(ArtifactToolSchemas['validations.report_text'], (p, a) => {
        const result = storage.lifecycle.jobs.reportText(p.id, p.offset)
        storage.lifecycle.jobs.observe(p.id, a.id)
        return result
      })
    ],
    [
      'validations.history',
      checked(ArtifactToolSchemas['validations.history'], p =>
        storage.lifecycle.jobs.history(p.id, p.afterSeq, p.limit)
      )
    ],
    [
      'validations.get',
      checked(ArtifactToolSchemas['validations.get'], (p, a) => {
        const result = storage.lifecycle.jobs.getForRequester(
          p.id,
          artifactSessionId(a)
        )
        storage.lifecycle.jobs.observe(p.id, a.id)
        return result
      })
    ],
    [
      'validations.manifest',
      checked(ArtifactToolSchemas['validations.manifest'], p =>
        storage.lifecycle.jobs.manifest(p.id, p.limit, p.cursor)
      )
    ],
    [
      'validations.read',
      checked(ArtifactToolSchemas['validations.read'], (p, a) =>
        storage.lifecycle.jobs.read(p.id, a.id, p.key, p.offset)
      )
    ],
    [
      'validations.read_next',
      checked(ArtifactToolSchemas['validations.read_next'], (p, a) =>
        storage.lifecycle.jobs.readNext(p.id, a.id)
      )
    ],
    [
      'validations.submit',
      checked(ArtifactToolSchemas['validations.submit'], ({ id, ...p }, a) =>
        storage.lifecycle.jobs.submit(id, a.id, p)
      )
    ],
    [
      'validations.create_report',
      checked(ArtifactToolSchemas['validations.create_report'], (p, a) =>
        storage.lifecycle.jobs.createReport(p.id, a.id, p.body)
      )
    ],
    [
      'actions.request',
      checked(ArtifactToolSchemas['actions.request'], (p, a) =>
        storage.lifecycle.authorization.request(p, artifactSessionId(a))
      )
    ],
    [
      'actions.status',
      checked(ArtifactToolSchemas['actions.status'], (p, a) =>
        storage.lifecycle.authorization.status(p.id, artifactSessionId(a))
      )
    ],
    [
      'artifacts.create',
      checked(ArtifactToolSchemas['artifacts.create'], (p, a) =>
        storage.create(p, a, registry.get(a.id)?.turnTaskContext)
      )
    ],
    [
      'artifacts.update_metadata',
      checked(
        ArtifactToolSchemas['artifacts.update_metadata'],
        ({ id, ...p }, a) => storage.updateMetadata(id, p, a)
      )
    ],
    [
      'artifacts.get',
      checked(ArtifactToolSchemas['artifacts.get'], p => storage.get(p.id))
    ],
    [
      'artifacts.list',
      checked(ArtifactToolSchemas['artifacts.list'], p =>
        storage.list(p.limit, p.cursor)
      )
    ],
    [
      'artifacts.get_content',
      checked(ArtifactToolSchemas['artifacts.get_content'], (p, a) =>
        storage.lifecycle.jobs.isValidator(a.id)
          ? storage.lifecycle.jobs.contentForSession(a.id, p.id, p.offset)
          : storage.readContent(p.id, p.offset, p.limit)
      )
    ],
    [
      'artifacts.history',
      checked(ArtifactToolSchemas['artifacts.history'], p =>
        storage.history(p.id, p.afterSeq, p.limit)
      )
    ],
    [
      'artifacts.relations',
      checked(
        ArtifactToolSchemas['artifacts.relations'],
        ({ id, ...options }) => storage.graph.relations(id, options)
      )
    ],
    [
      'artifacts.ancestry',
      checked(ArtifactToolSchemas['artifacts.ancestry'], p =>
        storage.graph.ancestry(p.id, p.limit, p.cursor)
      )
    ],
    [
      'sessions.journal_list',
      checked(ArtifactToolSchemas['sessions.journal_list'], p =>
        storage.journal.session(p)
      )
    ],
    [
      'tasks.journal_list',
      checked(
        ArtifactToolSchemas['tasks.journal_list'],
        ({ taskId, ...query }) => storage.journal.list(taskId, query)
      )
    ],
    [
      'tasks.journal_append',
      checked(
        ArtifactToolSchemas['tasks.journal_append'],
        ({ taskId, turnId, ...input }, actor) =>
          storage.journal.append(taskId, input, actor, turnId)
      )
    ],
    [
      'tasks.list',
      checked(ArtifactToolSchemas['tasks.list'], p =>
        storage.tasks.listByState(
          p.limit,
          p.cursor,
          p.search,
          p.state,
          p.tags,
          p.tagMode
        )
      )
    ],
    [
      'tasks.get',
      checked(ArtifactToolSchemas['tasks.get'], p => storage.tasks.get(p.id))
    ],
    [
      'tasks.create',
      checked(ArtifactToolSchemas['tasks.create'], (p, a) =>
        storage.tasks.create(p.requestId, p.input, a)
      )
    ],
    [
      'tasks.get_context',
      checked(ArtifactToolSchemas['tasks.get_context'], (_p, a) =>
        storage.tasks.getContext(a)
      )
    ],
    [
      'tasks.activate',
      checked(ArtifactToolSchemas['tasks.activate'], (p, a) =>
        storage.tasks.activate(p, a)
      )
    ],
    [
      'tasks.create_and_activate',
      checked(ArtifactToolSchemas['tasks.create_and_activate'], (p, a) =>
        storage.tasks.createAndActivate(p, a)
      )
    ],
    [
      'tasks.update',
      checked(ArtifactToolSchemas['tasks.update'], (p, a) =>
        storage.tasks.update(p.id, p.requestId, p.expectedVersion, p.input, a)
      )
    ],
    [
      'types.list',
      checked(ArtifactToolSchemas['types.list'], p =>
        storage.types.list(p.limit, p.cursor)
      )
    ],
    [
      'types.get',
      checked(ArtifactToolSchemas['types.get'], p => storage.types.get(p.id))
    ],
    [
      'types.create',
      checked(ArtifactToolSchemas['types.create'], (p, a) =>
        storage.types.create(p.requestId, p.id, p.input, a)
      )
    ],
    [
      'types.update',
      checked(ArtifactToolSchemas['types.update'], (p, a) =>
        storage.types.update(p.id, p.requestId, p.expectedVersion, p.input, a)
      )
    ],
    ['wiki.list', checked(ArtifactToolSchemas['wiki.list'], () => wiki.list())],
    [
      'wiki.search',
      checked(ArtifactToolSchemas['wiki.search'], p =>
        wiki.search(p.query, p.wikiIds ?? null, p.limit, p.cursor)
      )
    ],
    [
      'wiki.get_page',
      checked(ArtifactToolSchemas['wiki.get_page'], (p, a) =>
        wikiOperations.readPage(p, a.id)
      )
    ],
    [
      'wiki.read_snapshot',
      checked(ArtifactToolSchemas['wiki.read_snapshot'], p =>
        wiki.snapshot(p.wikiId, p.file)
      )
    ],
    [
      'wiki.create',
      checked(ArtifactToolSchemas['wiki.create'], (p, a) => {
        assertChat(a)
        return wiki.create(p, 'agent')
      })
    ],
    [
      'wiki.update',
      checked(ArtifactToolSchemas['wiki.update'], ({ wikiId, ...p }, a) => {
        assertChat(a)
        return wiki.update(wikiId, p, 'agent')
      })
    ],
    [
      'wiki.read_source',
      checked(ArtifactToolSchemas['wiki.read_source'], (p, a) =>
        wikiOperations.readSource(p, a.id)
      )
    ],
    [
      'wiki.propose_targets',
      checked(ArtifactToolSchemas['wiki.propose_targets'], (p, a) =>
        wikiOperations.proposeTargets(p, a.id)
      )
    ],
    [
      'wiki.put_page',
      checked(ArtifactToolSchemas['wiki.put_page'], (p, a) =>
        wikiOperations.putPage(p, a.id)
      )
    ],
    [
      'wiki.edit_page',
      checked(ArtifactToolSchemas['wiki.edit_page'], (p, a) =>
        wikiOperations.editPage(p, a.id)
      )
    ],
    [
      'wiki.lint_findings',
      checked(ArtifactToolSchemas['wiki.lint_findings'], (p, a) =>
        wikiOperations.lintFindings(p, a.id)
      )
    ],
    [
      'wiki.merge_pages',
      checked(ArtifactToolSchemas['wiki.merge_pages'], (p, a) =>
        wikiOperations.mergePages(p, a.id)
      )
    ],
    [
      'wiki.commit',
      checked(ArtifactToolSchemas['wiki.commit'], (p, a) =>
        wikiOperations.commit(p, a.id)
      )
    ],
    [
      'wiki.submit_report',
      checked(ArtifactToolSchemas['wiki.submit_report'], (p, a) =>
        wikiOperations.submitReport(p, a.id)
      )
    ],
    [
      'wiki.ingest',
      checked(ArtifactToolSchemas['wiki.ingest'], (p, a) => {
        assertChat(a)
        return wikiOperations.startFromChat(p, a.id)
      })
    ],
    [
      'wiki.lint',
      checked(ArtifactToolSchemas['wiki.lint'], (p, a) => {
        assertChat(a)
        return wikiOperations.startLint(p, { sessionId: a.id })
      })
    ],
    [
      'wiki.query',
      checked(ArtifactToolSchemas['wiki.query'], (p, a) => {
        assertChat(a)
        return wikiOperations.startQuery(p, { sessionId: a.id })
      })
    ],
    [
      'wiki.submit_answer',
      checked(ArtifactToolSchemas['wiki.submit_answer'], (p, a) =>
        wikiOperations.submitAnswer(p, a.id)
      )
    ]
  ])
  app.post<{
    Params: Static<typeof ArtifactBridgeParams>
    Body: Static<typeof ArtifactBridgeBody>
  }>(
    ARTIFACT_BRIDGE_ROUTE,
    {
      bodyLimit: ARTIFACT_BRIDGE_BODY_LIMIT,
      schema: {
        tags: ['artifacts'],
        summary: 'Call a session-scoped artifact tool',
        params: ArtifactBridgeParams,
        body: ArtifactBridgeBody,
        response: {
          200: ArtifactBridgeResponse,
          403: ERROR_RESPONSES['4xx'],
          ...ERROR_RESPONSES
        }
      }
    },
    async request => {
      // The access hook checked the key before parsing. Check again: the session may close during parsing.
      const sessionId = registry.authenticateArtifactKey(
        request.headers.authorization
      )
      if (!sessionId) {
        throw new ForbiddenError('Artifact session access denied.')
      }
      storage.lifecycle.jobs.assertOperation(
        sessionId,
        request.params.operation,
        request.body
      )
      const operation = operations.get(request.params.operation)
      if (!operation && request.params.operation !== 'ui.render') {
        throw new ArtifactInputError('Artifact operation is unavailable.')
      }
      if (request.params.operation === 'ui.render') {
        if (!Value.Check(ArtifactToolSchemas['ui.render'], request.body)) {
          throw new ArtifactInputError('Invalid UI parameters.')
        }
        const session = registry.get(sessionId)
        if (!session) throw new ForbiddenError('Session unavailable.')
        const result = await session.renderUi(request.body, () => {
          if (
            registry.authenticateArtifactKey(request.headers.authorization) !==
            sessionId
          ) {
            throw new ForbiddenError('Session key revoked.')
          }
        })
        return { ...result, busUnread: bus.count(sessionId) }
      }
      const result = await operation!(request.body, {
        kind: 'agent',
        id: sessionId
      })
      return {
        ...(isRecord(result) ? result : {}),
        busUnread: bus.count(sessionId)
      }
    }
  )
}

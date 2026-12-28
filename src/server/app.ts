import { WakeScheduler } from './services/agent/wake-scheduler.ts'
import { BusService } from './services/bus.service.ts'
import { ArtifactNotFoundError } from './errors/artifacts.ts'
import { BusRepository } from './repositories/bus.repo.ts'
import { taskJournalRoutes, taskHandoffRoutes } from './routes/task-journal.ts'
import { TaskHandoffService } from './services/task-handoff.service.ts'
import { artifactActionRoutes } from './routes/artifact-actions.ts'
import { artifactTransitionRoutes } from './routes/artifact-transitions.ts'
import { addressUrl } from '../shared/network/address-url.ts'
import { artifactAgentRoutes } from './routes/artifact-agent.ts'
import type { AgentSessionRegistry } from './services/agent/session-registry.ts'
import { ForbiddenError } from './errors/http.ts'
import { artifactDefinitionRoutes } from './routes/artifact-definitions.ts'
import { DEFAULT_DB_PREFIX } from '../shared/app/storage-constants.ts'
import { BUS_CLEANUP_INTERVAL_MS } from '../shared/bus/constants.ts'
import { artifactRoutes } from './routes/artifacts.ts'
import { ArtifactStorageService } from './services/artifact-storage.service.ts'
import { ArtifactMaintenanceService } from './services/artifact-maintenance.service.ts'
import { watchNotes } from './services/notes-watcher.service.ts'
import { notesRoutes } from './routes/notes.ts'
import { wikiRoutes } from './routes/wiki.ts'
import { wikiOperationRoutes } from './routes/wiki-operations.ts'
import { WikiService } from './services/wiki/wiki.service.ts'
import { WikiChecksService } from './services/wiki/wiki-checks.service.ts'
import { WikiOperationsService } from './services/wiki/wiki-operations.service.ts'
import { watchWikis } from './services/wiki/wiki-watcher.service.ts'
import { NotesService } from './services/notes.service.ts'
import { NotFoundError } from './errors/http.ts'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify'
import fastifyStatic from '@fastify/static'
import { ajvFilePlugin } from '@fastify/multipart'
import fastifyWebsocket from '@fastify/websocket'
import {
  terminalRoutes,
  TERMINAL_WEBSOCKET_OPTIONS
} from './routes/terminal.ts'
import { TerminalRegistry } from './services/terminal/registry.ts'
import { loadPty, terminalSupported } from './services/terminal/backend.ts'
import fastifySwagger from '@fastify/swagger'
import fastifySwaggerUi from '@fastify/swagger-ui'
// @fastify/sse's published types declare an ESM default export that doesn't match
// its actual CJS runtime shape, so the default import resolves to the whole module
// namespace under NodeNext — cast it back to the plugin function type.
import fastifySseImport from '@fastify/sse'
import { healthRoutes } from './routes/health.ts'
import { appInfoRoutes } from './routes/app-info.ts'
import { diffRoutes } from './routes/diff.ts'
import { projectFileRoutes } from './routes/project-files.ts'
import { gitRoutes } from './routes/git.ts'
import { reviewRoutes } from './routes/reviews.ts'
import { commentRoutes } from './routes/comments.ts'
import { exportRoutes } from './routes/export.ts'
import { eventRoutes } from './routes/events.ts'
import { agentRoutes } from './routes/agent.ts'
import { agentTemplateRoutes } from './routes/agent-templates.ts'
import { AgentCapabilitiesService } from './services/agent-capabilities.service.ts'
import { AgentTemplateService } from './services/agent-template.service.ts'
import { openApiRoutes } from './routes/openapi.ts'
import { openApiOptions } from './config/openapi.ts'
import { createSessionRegistry } from './services/agent/session-registry.ts'
import { AgentLimitsService } from './services/agent/agent-limits.service.ts'
import type { AgentLimitProbe } from './adapters/agents/limits/probe.ts'
import type { AgentPreset } from '../shared/agents/types.ts'
import { createTestDatabase } from './db/index.ts'
import { createEventBus, type EventBus } from './event-bus.ts'
import { watchRepository } from './services/file-watcher.service.ts'
import { RepositoryState } from './services/repository-state.ts'
import { monitorRepository } from './services/repository-monitor.service.ts'
import { NotGitRepositoryError } from './errors/git.ts'
import type { RepositoryReason } from '../shared/app/types.ts'
import fastifyCookie from '@fastify/cookie'
import fastifyPlugin from 'fastify-plugin'
import { DeviceService } from './services/device.service.ts'
import { DeviceConnections } from './services/device-connections.ts'
import { createAccessHook } from './hooks/access/require-access.ts'
import { deviceRoutes } from './routes/devices.ts'
import { AllowedHosts } from './utils/allowed-hosts.ts'
import type { Device } from '../shared/devices/types.ts'
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- documented workaround above
const fastifySse = fastifySseImport as unknown as FastifyPluginAsync

// Expired records leave the database within this time (ADR 0079, item 8).
const DEVICE_SWEEP_MS = 60 * 60 * 1000
// Open connections of a device that lost access close within this time,
// also when another server process on the same database revoked it.
// One indexed SELECT per connected device.
const DEVICE_RECHECK_MS = 2000
// Routes that need Git. The mode without a repository answers them with 409 (ADR 0138).
const GIT_ROUTE_PREFIXES = [
  '/api/git/',
  '/api/diff/',
  '/api/reviews',
  '/api/comments/'
]
// Git routes that work in both modes: the file tree and file reads of the working tree (and `/api/git/info`).
const WORKTREE_ROUTES = new Set(['/api/git/tree/:ref', '/api/git/file/*'])
// A wildcard bind accepts loopback connections; the MCP process connects there.
const WILDCARD_LOOPBACK: Record<string, string> = {
  '::': '::1',
  '0.0.0.0': '127.0.0.1'
}

export interface BuildAppOptions {
  /** Launch directory used for project notes; it can differ from the Git root. */
  projectPath?: string
  /** Notes storage path, resolved relative to projectPath. */
  notesDir?: string
  /** Wiki root, resolved relative to projectPath. Default: .githuman/wiki (ADR 0150). */
  wikiDir?: string
  /** Directory containing the built SPA (index.html + assets). Omit if no SPA should be served (e.g. some tests). */
  staticRoot?: string
  /** Git repository this server instance operates on. Defaults to process.cwd(). */
  repositoryPath?: string
  /** Database for reviews/comments. Defaults to a throwaway in-memory database — production callers (server-runtime) must pass a real file-backed one. */
  db?: DatabaseSync
  artifactPrefix?: string
  artifacts?: ArtifactStorageService
  /** Bus used to notify SSE clients of review/comment changes. Defaults to a fresh, process-local bus. */
  eventBus?: EventBus
  /** Starts in the mode without a Git repository (ADR 0138). The reason tells why. Default: a repository exists. */
  repositoryUnavailable?: RepositoryReason
  /** Watches the repository's working tree and publishes 'files:changed' SSE events on change. Off by default — the real server enables it; tests don't need it and it would otherwise watch process.cwd() by default. */
  watchFiles?: boolean
  /** Lets open pages detect a server restart (see ServerHello). Random by default. */
  instanceId?: string
  /**
   * Enables the agent chat routes (ADR 0023) with these launch presets. Off by
   * default. The routes are a remote-execution surface: their hook accepts
   * only local requests (ADR 0079). Tests pass a fake-agent preset.
   */
  agentPresets?: readonly AgentPreset[]
  /**
   * Checks of subscription limits by preset id (ADR 0123). Off by default: they
   * start the installed agent CLI, which the real server enables.
   */
  agentLimitProbes?: Readonly<Record<string, AgentLimitProbe>>
  /**
   * Serves Swagger UI at `/api/docs`. Off by default: `dev:server` and the
   * `--api-docs` flag turn it on. `/api/openapi.json` is always served.
   */
  apiDocs?: boolean
  /** Receives validator debug lines. Its presence keeps validator sessions open (`--debug-validation`). */
  onValidationDebug?: (line: string) => void
  /** Reports when an ordinary chat has no channel for its session instructions. */
  onMissingInstructionChannel?: (sessionId: string, presetId: string) => void
  /** Exact host names that LAN requests may use besides the machine addresses (ADR 0079). */
  allowedHosts?: readonly string[]
  /** Tells the operator about a pairing request, for example in the console. */
  onPairingRequest?: (device: Device) => void
  /** Clock of the device service; tests move it. */
  now?: () => number
  terminalEnabled?: boolean
  terminalRegistry?: TerminalRegistry
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    // Logging is off. Redact the Authorization header before you turn it on:
    // it carries the agent session key (ADR 0096).
    logger: false,
    forceCloseConnections: true,
    ajv: {
      plugins: [
        ajv => {
          ajvFilePlugin(ajv)
          return ajv
        }
      ]
    }
  })
  const allowedHosts = new AllowedHosts(options.allowedHosts)
  const repositoryPath = options.repositoryPath ?? process.cwd()
  const db = options.db ?? createTestDatabase()
  const eventBus = options.eventBus ?? createEventBus()
  const repositoryState = new RepositoryState(
    options.repositoryUnavailable ?? null
  )
  app.addHook('preHandler', async request => {
    if (repositoryState.isRepository) return
    const url = request.routeOptions.url ?? ''
    if (!GIT_ROUTE_PREFIXES.some(prefix => url.startsWith(prefix))) return
    if (url === '/api/git/info') return
    if (WORKTREE_ROUTES.has(url)) {
      const source = url === '/api/git/file/*' ? request.query : request.params
      if (
        typeof source === 'object' &&
        source !== null &&
        'ref' in source &&
        source.ref === 'WORKTREE'
      ) {
        return
      }
    }
    throw new NotGitRepositoryError(
      'The directory has no Git repository. Run git init to start one.'
    )
  })

  const devices = new DeviceService(db, {
    ...(options.now ? { now: options.now } : {}),
    onChange: () => eventBus.publish({ type: 'devices:changed' })
  })
  const deviceConnections = new DeviceConnections(devices)
  // Set after the access hook exists, because the registry needs the listening server address.
  let agentRegistry: AgentSessionRegistry | undefined
  devices.removeExpired()
  const sweep = setInterval(() => devices.removeExpired(), DEVICE_SWEEP_MS)
  sweep.unref()
  const recheck = setInterval(
    () => deviceConnections.recheck(),
    DEVICE_RECHECK_MS
  )
  recheck.unref()
  app.addHook('onClose', async () => {
    clearInterval(sweep)
    clearInterval(recheck)
  })
  // Windows includes a PTY binary, but the shell and process list are Unix-only.
  const terminalEnabled =
    options.terminalEnabled === true && terminalSupported()

  if (terminalEnabled) {
    app.register(fastifyWebsocket, TERMINAL_WEBSOCKET_OPTIONS)
  }
  app.register(fastifySse)
  app.decorateRequest('access', null)
  app.register(fastifyCookie)
  // Registered after the cookie and WebSocket plugins: the hook needs parsed
  // cookies, and a rejected upgrade before the WebSocket hook leaves the socket open.
  app.register(
    fastifyPlugin(async root => {
      root.addHook(
        'onRequest',
        createAccessHook({
          devices,
          allowedHosts,
          authorizeArtifactAgent(request, reply) {
            const id = agentRegistry?.authenticateArtifactKey(
              request.headers.authorization
            )
            if (!id || !agentRegistry) {
              throw new ForbiddenError('Artifact session access denied.')
            }
            const release = agentRegistry.trackArtifactRequest(id, () =>
              reply.raw.destroy()
            )
            reply.raw.once('finish', release)
            reply.raw.once('close', release)
          }
        })
      )
    })
  )

  // The spec collects routes as they are added, so it comes before them.
  app.register(fastifySwagger, openApiOptions())
  if (options.apiDocs) {
    app.register(fastifySwaggerUi, { routePrefix: '/api/docs' })
  }
  app.register(openApiRoutes)
  app.register(healthRoutes)
  app.register(appInfoRoutes, {
    repository: () => ({
      available: repositoryState.isRepository,
      reason: repositoryState.reason
    }),
    terminalCapability: async () => ({
      available: terminalEnabled,
      mode: terminalEnabled ? ((await loadPty()) ? 'pty' : 'pipe') : null
    })
  })
  const projectPath = options.projectPath ?? repositoryPath
  const notes = new NotesService(
    projectPath,
    resolve(projectPath, options.notesDir ?? '.githuman/notes'),
    options.notesDir === undefined,
    eventBus,
    db
  )
  app.register(notesRoutes, { service: notes })
  app.addHook('onClose', async () => {
    await notes.identity.close()
  })
  if (options.watchFiles) {
    const watcher = watchNotes(notes, () =>
      eventBus.publish({ type: 'notes:changed' })
    )
    app.addHook('onClose', async () => {
      watcher.close()
    })
  }
  const wiki = new WikiService({
    db,
    root: resolve(projectPath, options.wikiDir ?? '.githuman/wiki'),
    eventBus,
    noteExists: (storageId, noteId) => {
      const catalog = notes.identity.catalog
      const note =
        storageId === catalog.storageId ? catalog.get(noteId) : undefined
      return note?.presence === 'present' && !note.deletedAt
    }
  })
  const wikiChecks = new WikiChecksService({ db, wiki })
  app.addHook('onReady', () => wikiChecks.recover())
  app.register(wikiRoutes, { service: wiki, checks: wikiChecks })
  app.addHook('onClose', async () => {
    await wiki.close()
  })
  const artifacts =
    options.artifacts ??
    new ArtifactStorageService({
      db,
      repositoryPath,
      prefix: options.artifactPrefix ?? DEFAULT_DB_PREFIX,
      eventBus
    })
  app.register(artifactRoutes, { service: artifacts })
  app.register(artifactActionRoutes, {
    service: artifacts.lifecycle,
    recheckAccess: createAccessHook({ devices, allowedHosts })
  })
  artifacts.lifecycle.transitions.setActorGuard(
    actor => actor.id === 'local' || devices.isTrusted(actor.id)
  )
  artifacts.lifecycle.transitions.setErrorHandler(error =>
    app.log.error({ err: error }, 'Artifact transition work failed')
  )
  if (options.onValidationDebug) {
    artifacts.lifecycle.jobs.setDebug(options.onValidationDebug)
  }
  app.register(artifactTransitionRoutes, {
    service: artifacts.lifecycle.transitions,
    recheckAccess: createAccessHook({ devices, allowedHosts })
  })
  app.addHook('onReady', async () => {
    artifacts.lifecycle.jobs.recover()
    artifacts.lifecycle.transitions.start()
  })
  app.addHook('onClose', async () => {
    artifacts.lifecycle.transitions.stop()
    artifacts.lifecycle.jobs.close()
  })
  app.register(artifactDefinitionRoutes, { storage: artifacts })
  app.register(taskJournalRoutes, { storage: artifacts })
  const artifactMaintenance = new ArtifactMaintenanceService({
    storage: artifacts,
    onError: (error, phase) => {
      app.log.error({ err: error, phase }, 'Artifact maintenance failed')
    }
  })
  app.addHook('onReady', async () => {
    artifactMaintenance.start()
  })
  app.addHook('onClose', async () => {
    artifactMaintenance.stop()
  })
  app.register(diffRoutes, { repositoryPath })
  app.register(gitRoutes, { repositoryPath, state: repositoryState })
  app.register(projectFileRoutes, { repositoryPath })
  app.register(reviewRoutes, { repositoryPath, db, eventBus })
  app.register(commentRoutes, { db, eventBus })
  app.register(exportRoutes, { db, repositoryPath })
  app.register(deviceRoutes, {
    devices,
    ...(options.onPairingRequest
      ? { onPairingRequest: options.onPairingRequest }
      : {})
  })
  app.register(eventRoutes, {
    eventBus,
    connections: deviceConnections,
    instanceId: options.instanceId ?? randomUUID()
  })

  if (terminalEnabled) {
    app.register(terminalRoutes, {
      deviceConnections,
      registry:
        options.terminalRegistry ??
        new TerminalRegistry({
          repositoryPath,
          onLifecycle: event =>
            app.log.info({ terminal: event }, 'Terminal lifecycle')
        })
    })
  }

  if (options.agentPresets) {
    // The registry feeds this service, so the service gets its agents after the registry.
    const capabilities = new AgentCapabilitiesService(db)
    const limits = new AgentLimitsService(options.agentLimitProbes ?? {}, () =>
      eventBus.publish({ type: 'agent-limits:changed' })
    )
    const registry = createSessionRegistry({
      limits,
      onConfig: (presetId, configOptions) => {
        try {
          capabilities.record(presetId, configOptions)
        } catch (error) {
          app.log.error({ err: error }, 'Could not save agent capabilities')
        }
      },
      presets: options.agentPresets,
      connections: deviceConnections,
      artifactUrl: () => {
        const address = app.server.address()
        // Before listen there is no address; only tests that skip listen get here.
        if (!address) return undefined
        if (typeof address === 'string') {
          throw new Error(
            `Artifact tools need a TCP address, but the server listens on "${address}".`
          )
        }
        return `${addressUrl(WILDCARD_LOOPBACK[address.address] ?? address.address, address.port)}/`
      },
      repositoryPath,
      onJournalEvent: (turn, eventId, event, redact, provenance) =>
        artifacts.journal.recordEvent(turn, eventId, event, redact, provenance),
      onTurnComplete: (turn, outcome, context, usage) =>
        artifacts.journal.recordTurn(turn, outcome, context, usage),
      onJournalError: error =>
        app.log.error({ err: error }, 'Could not save task journal'),
      onMissingInstructionChannel: options.onMissingInstructionChannel,
      // The new agent context must not use what the old one requested (ADR 0163).
      onSessionCleared: sessionId => {
        try {
          artifacts.lifecycle.authorization.revokeSession(sessionId)
        } catch (error) {
          app.log.error({ err: error }, 'Could not revoke artifact grants')
        }
      },
      taskIds: sessionId => artifacts.definitions.assignment(sessionId).taskIds,
      taskAssignment: sessionId => artifacts.definitions.assignment(sessionId)
    })
    const bus = new BusService(
      new BusRepository(db),
      registry,
      message => {
        // The frozen turn context wins, as for artifacts: a manual selection applies to the next response.
        const turn = registry.get(message.senderSessionId)?.turnTaskContext
        const taskIds =
          turn?.taskIds ??
          artifacts.definitions.assignment(message.senderSessionId).taskIds
        for (const taskId of taskIds) {
          try {
            artifacts.journal.fact(
              taskId,
              `bus:${message.id}`,
              'bus_message',
              `${message.senderSessionId} → ${message.recipientSessionId} (${message.type}) githuman://bus/message/${message.id}`,
              turn ?? { sessionId: message.senderSessionId }
            )
          } catch (error) {
            // A deleted task must not reject the message or the facts of other tasks.
            if (!(error instanceof ArtifactNotFoundError)) throw error
          }
        }
        if (taskIds.length) artifacts.journal.changed()
      },
      error => app.log.error({ err: error }, 'Could not complete agent asks')
    )
    const wake = new WakeScheduler(bus, error =>
      app.log.error({ err: error }, 'Could not deliver agent inbox')
    )
    artifacts.onLifecycleInbox = (sessionId, type, id, state) => {
      try {
        bus.enqueueLifecycle(sessionId, type, id, artifacts.storeId, state)
      } catch (error) {
        app.log.error({ err: error }, 'Could not queue lifecycle event')
      }
    }
    bus.recover()
    const busMaintenance = setInterval(() => {
      try {
        bus.cleanup()
      } catch (error) {
        app.log.error({ err: error }, 'Could not clean up agent bus')
      }
    }, BUS_CLEANUP_INTERVAL_MS)
    busMaintenance.unref()
    app.addHook('onClose', async () => {
      clearInterval(busMaintenance)
      wake.close()
      bus.close()
    })
    capabilities.attach({
      presets: () => registry.listPresets(),
      openProbe: presetId => registry.openProbe(presetId)
    })
    const templates = new AgentTemplateService(db, () => registry.listPresets())
    const wikiOperations = new WikiOperationsService({
      db,
      wiki,
      notes,
      registry,
      templates,
      eventBus,
      bus
    })
    app.addHook('onReady', async () => {
      await wikiOperations.recoverIngest()
      await wikiOperations.recoverLint()
      wikiOperations.recoverOutbox()
    })
    app.register(wikiOperationRoutes, { service: wikiOperations })
    wiki.onDeleted(id => void wikiOperations.cancelForWiki(id))
    app.addHook('onClose', () => {
      wikiOperations.close()
    })
    const handoffs = new TaskHandoffService(
      artifacts,
      registry,
      repositoryPath,
      actor => actor.id === 'local' || devices.isTrusted(actor.id),
      templates
    )
    handoffs.setErrorHandler(error =>
      app.log.error({ err: error }, 'Could not finish task handoff')
    )
    app.register(taskHandoffRoutes, { handoffs })
    app.addHook('onClose', async () => {
      await handoffs.close()
    })
    agentRegistry = registry
    app.register(artifactAgentRoutes, {
      storage: artifacts,
      registry,
      bus,
      wiki,
      wikiOperations
    })
    artifacts.tasks.attachSessions(registry)
    artifacts.journal.attachSessions(registry)
    artifacts.lifecycle.attachSessions(registry)
    artifacts.lifecycle.attachTemplates(templates)
    app.register(agentTemplateRoutes, { templates, capabilities })
    app.register(agentRoutes, {
      limits,
      wake,
      artifacts,
      notes,
      registry,
      templates,
      db,
      repositoryPath,
      state: repositoryState,
      eventBus,
      connections: deviceConnections
    })
  }

  if (options.watchFiles) {
    let watcher: { close: () => void } | undefined
    let monitor: { close: () => void } | undefined
    const startWatcher = () => {
      watcher = watchRepository(repositoryPath, () => {
        eventBus.publish({ type: 'files:changed' })
      })
    }
    if (repositoryState.isRepository) {
      startWatcher()
    } else {
      monitor = monitorRepository(repositoryPath, repositoryState, () => {
        startWatcher()
        eventBus.publish({ type: 'repository:changed' })
      })
    }
    app.addHook('onClose', async () => {
      monitor?.close()
      watcher?.close()
    })
  }

  if (options.watchFiles) {
    let watcher: ReturnType<typeof watchWikis> | undefined
    // Recovery must capture durable decisions before polling can start the writer.
    app.addHook('onReady', async () => {
      watcher = watchWikis(
        wiki,
        wikiId => eventBus.publish({ type: 'wiki:changed', wikiId }),
        error => app.log.error({ err: error }, 'Wiki watcher failed')
      )
    })
    app.addHook('onClose', async () => {
      watcher?.close()
    })
  }

  if (options.staticRoot) {
    const staticRoot = options.staticRoot

    app.register(fastifyStatic, {
      root: staticRoot,
      wildcard: false
    })
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/') || !options.staticRoot) {
      throw new NotFoundError(`Route ${request.url} not found`)
    }

    const indexHtml = readFileSync(
      join(options.staticRoot, 'index.html'),
      'utf-8'
    )
    reply.code(200).type('text/html').send(indexHtml)
  })

  return app
}

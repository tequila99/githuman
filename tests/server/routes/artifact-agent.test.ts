import { migrateArtifactSourcePaths } from '../../../scripts/migrate-artifact-source-paths.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { FastifyInstance } from 'fastify'
import type { AgentPreset } from '../../../src/shared/agents/types.ts'
import { buildApp } from '../../../src/server/app.ts'
import { BusRepository } from '../../../src/server/repositories/bus.repo.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { ArtifactStorageService } from '../../../src/server/services/artifact-storage.service.ts'
import { MAX_ARTIFACT_BODY_BYTES } from '../../../src/shared/artifacts/constants.ts'
import {
  ARTIFACT_AGENT_KEY_ENV,
  ARTIFACT_AGENT_URL_ENV
} from '../../../src/shared/artifacts/mcp-constants.ts'

// Real CLI entry point, started exactly as the server starts it for an agent.
const CLI_ENTRY = join(import.meta.dirname, '../../../src/cli/index.ts')
// Page size for reading a stored document back through MCP.
const CONTENT_PAGE_BYTES = 64 * 1024

// Exercise the same ACP preset entrypoint used by the transport probe.
const PRESET = {
  id: 'fake',
  title: 'Fake MCP',
  command: process.execPath,
  args: [join(import.meta.dirname, '../fixtures/fake-acp-mcp-agent.ts')],
  autoApprovesEdits: false
}

async function waitReady(app: FastifyInstance, sessionId: string) {
  let state: { status: string; error: string | null } = {
    status: 'starting',
    error: null
  }
  const deadline = Date.now() + 20_000
  while (state.status === 'starting' && Date.now() < deadline) {
    await delay(20)
    state = (await app.inject(`/api/agent/sessions/${sessionId}`)).json()
  }
  assert.equal(state.status, 'ready', state.error ?? 'agent timeout')
}

/** Starts a fake agent session and returns the key the server gave to its MCP process. */
async function startSession(app: FastifyInstance) {
  let authorization: string | undefined
  app.addHook('onRequest', async request => {
    if (request.url.includes('/agent/artifacts/')) {
      authorization ??= request.headers.authorization
    }
  })
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  const created = await app.inject({
    method: 'POST',
    url: '/api/agent/sessions',
    payload: { presetId: 'fake' }
  })
  assert.equal(created.statusCode, 201, created.body)
  const sessionId = created.json<{ id: string }>().id
  await waitReady(app, sessionId)
  assert.ok(authorization)
  return { url, sessionId, authorization }
}

/** Starts two sessions; the fake agent calls the bridge on start, so each key arrives in order. */
async function startTwoSessions(app: FastifyInstance) {
  const keys: string[] = []
  app.addHook('onRequest', async request => {
    const key = request.headers.authorization
    if (
      request.url.includes('/agent/artifacts/') &&
      key &&
      !keys.includes(key)
    ) {
      keys.push(key)
    }
  })
  await app.listen({ host: '127.0.0.1', port: 0 })
  const sessions = []
  for (const index of [0, 1]) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      payload: { presetId: 'fake' }
    })
    assert.equal(created.statusCode, 201, created.body)
    const sessionId = created.json<{ id: string }>().id
    await waitReady(app, sessionId)
    const authorization = keys[index]
    assert.ok(authorization)
    sessions.push({ sessionId, authorization })
  }
  return sessions
}

function setup(
  t: TestContext,
  now?: () => number,
  allowedHosts?: string[],
  preset = PRESET,
  presets: AgentPreset[] = [preset]
) {
  const root = mkdtempSync(join(tmpdir(), 'ght-http-mcp-'))
  const db = createTestDatabase()
  const storage = new ArtifactStorageService({
    db,
    repositoryPath: root,
    prefix: 'ght-',
    now
  })
  const app = buildApp({
    repositoryPath: root,
    db,
    artifacts: storage,
    agentPresets: presets,
    allowedHosts,
    now
  })
  t.after(async () => {
    await app.close()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  return { app, storage, db }
}

test(
  'actual ACP → CLI stdio → HTTP → storage preserves data, actor, errors and revoke',
  { timeout: 30_000 },
  async t => {
    const { app, storage } = setup(t)
    let authorization: string | undefined
    app.addHook('onRequest', async request => {
      if (request.url.includes('/agent/artifacts/')) {
        authorization ??= request.headers.authorization
      }
    })
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    const created = await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      payload: { presetId: 'fake' }
    })
    assert.equal(created.statusCode, 201, created.body)
    const sessionId = created.json<{ id: string }>().id
    let state: { status: string; error: string | null } = {
      status: 'starting',
      error: null
    }
    const deadline = Date.now() + 20_000
    while (state.status === 'starting' && Date.now() < deadline) {
      await delay(20)
      state = (await app.inject(`/api/agent/sessions/${sessionId}`)).json()
    }
    assert.equal(state.status, 'ready', state.error ?? 'agent timeout')
    assert.ok(authorization)
    assert.equal(storage.list().items.length, 1)
    const artifact = storage.list().items[0]
    const history = storage.history(artifact.id)
    assert.ok(JSON.stringify(history).includes(sessionId))
    const bridge = (operation: string, body: unknown, headers = {}) =>
      fetch(`${url}/api/agent/artifacts/${operation}`, {
        method: 'POST',
        headers: {
          authorization: authorization!,
          'content-type': 'application/json',
          ...headers
        },
        body: JSON.stringify(body)
      })
    const badHost = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/artifacts.list',
      headers: { authorization, host: 'evil.example' },
      payload: {}
    })
    assert.equal(badHost.statusCode, 403)
    const other = setup(t)
    const foreignRuntime = await other.app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/artifacts.list',
      headers: { authorization },
      payload: {}
    })
    assert.equal(foreignRuntime.statusCode, 403)
    const all = await bridge('artifacts.get', { id: artifact.id })
    assert.deepEqual(await all.json(), { ...artifact, busUnread: 0 })
    const escaped = await bridge('artifacts.create', {
      requestId: 'escaped',
      body: '\u0001'.repeat(MAX_ARTIFACT_BODY_BYTES),
      metadata: { title: 'Escaped', tags: [] }
    })
    assert.equal(escaped.status, 200, await escaped.text())
    const large = await bridge('artifacts.create', {
      requestId: 'too-large',
      body: 'я'.repeat(MAX_ARTIFACT_BODY_BYTES),
      metadata: { title: 'Large', tags: [] }
    })
    assert.equal(large.status, 413)
    await large.arrayBuffer()
    const task = await bridge('tasks.create', {
      requestId: 'task',
      input: { title: 'Task', state: 'open', externalUrl: null }
    })
    const taskResult = await task.json()
    assert.equal(task.status, 200)
    const types = await bridge('types.list', {})
    assert.deepEqual(await types.json(), {
      ...storage.types.list(),
      busUnread: 0
    })
    const unknown = await bridge('change_sets.commit', {})
    assert.equal(unknown.status, 400)
    await unknown.arrayBuffer()
    const closed = await app.inject({
      method: 'DELETE',
      url: `/api/agent/sessions/${sessionId}`
    })
    assert.equal(closed.statusCode, 204, closed.body)
    const replay = await bridge('artifacts.list', {})
    assert.equal(replay.status, 403)
    await replay.arrayBuffer()
    assert.ok(taskResult)
  }
)

test(
  'wildcard IPv4 and IPv6 binds provide a usable MCP server URL',
  { timeout: 30_000 },
  async t => {
    for (const host of ['0.0.0.0', '::']) {
      await t.test(host, async child => {
        const { app, storage } = setup(child)
        try {
          await app.listen({ host, port: 0 })
        } catch (error) {
          if (
            error instanceof Error &&
            'code' in error &&
            ['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(String(error.code))
          ) {
            child.skip('IPv6 is unavailable on this host')
            return
          }
          throw error
        }
        const created = await app.inject({
          method: 'POST',
          url: '/api/agent/sessions',
          payload: { presetId: 'fake' }
        })
        const id = created.json<{ id: string }>().id
        let state: { status: string; error: string | null }
        const deadline = Date.now() + 20_000
        do {
          await delay(20)
          state = (await app.inject(`/api/agent/sessions/${id}`)).json()
        } while (state.status === 'starting' && Date.now() < deadline)
        assert.equal(state.status, 'ready', state.error ?? 'timeout')
        assert.equal(storage.list().items.length, 1)
      })
    }
  }
)

test(
  'MCP stdio carries a worst-case escaped create and reads the exact bytes back',
  { timeout: 60_000 },
  async t => {
    const { app } = setup(t)
    const { url, authorization } = await startSession(app)
    const client = new Client({ name: 'limit-probe', version: '1.0.0' })
    t.after(() => client.close())
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [CLI_ENTRY, 'mcp', '--stdio'],
        env: {
          [ARTIFACT_AGENT_URL_ENV]: `${url}/`,
          [ARTIFACT_AGENT_KEY_ENV]: authorization.slice('Bearer '.length)
        },
        stderr: 'pipe'
      })
    )
    // Control characters escape to six bytes each, which is the largest JSON form.
    const body = '\u0001'.repeat(MAX_ARTIFACT_BODY_BYTES)
    const tags = Array.from(
      { length: 20 },
      (_, index) => String(index).padStart(3, '\u0001') + '\u0001'.repeat(125)
    )
    const created = await client.callTool({
      name: 'artifacts_create',
      arguments: {
        requestId: 'worst-case',
        body,
        metadata: { title: '\u0001'.repeat(1000), tags }
      }
    })
    assert.notEqual(created.isError, true, JSON.stringify(created.content))
    const id = (created.structuredContent as { id: string }).id
    let text = ''
    let offset: number | null = 0
    let total = 0
    while (offset !== null) {
      const page = await client.callTool({
        name: 'artifacts_get_content',
        arguments: { id, offset, limit: CONTENT_PAGE_BYTES }
      })
      assert.notEqual(page.isError, true, JSON.stringify(page.content))
      const chunk = page.structuredContent as {
        text: string
        nextOffset: number | null
        totalBytes: number
      }
      text += chunk.text
      total = chunk.totalBytes
      offset = chunk.nextOffset
    }
    assert.equal(Buffer.byteLength(text), total)
    assert.ok(text.endsWith(body))
    // The same connection stays usable after the largest message.
    const listed = await client.callTool({ name: 'types_list', arguments: {} })
    assert.notEqual(listed.isError, true)
    // A body over the byte limit but under the character limit gets a readable server error.
    const tooLarge = await client.callTool({
      name: 'artifacts_create',
      arguments: {
        requestId: 'too-large-bytes',
        body: 'я'.repeat(MAX_ARTIFACT_BODY_BYTES),
        metadata: { title: 'Large', tags: [] }
      }
    })
    assert.equal(tooLarge.isError, true)
    assert.equal(
      (tooLarge.structuredContent as { statusCode: number }).statusCode,
      413
    )
    // A body over the character limit fails local validation and names the field.
    const overLimit = await client.callTool({
      name: 'artifacts_create',
      arguments: {
        requestId: 'too-large-chars',
        body: 'a'.repeat(MAX_ARTIFACT_BODY_BYTES + 1),
        metadata: { title: 'Large', tags: [] }
      }
    })
    assert.equal(overLimit.isError, true)
    assert.match(JSON.stringify(overLimit.content), /\/body/)
  }
)

test(
  'bridge key grants only the bridge route, and only to a valid key',
  { timeout: 60_000 },
  async t => {
    const { app, storage } = setup(t, undefined, ['lan.test'])
    // Revokes the session after the access hook accepted the key and before the handler runs.
    const live = { sessionId: '' }
    app.addHook('preHandler', async request => {
      if (request.headers['x-revoke'] === '1') {
        await app.inject({
          method: 'DELETE',
          url: `/api/agent/sessions/${live.sessionId}`
        })
      }
    })
    const { sessionId, authorization } = await startSession(app)
    live.sessionId = sessionId
    const bridge = (
      headers: Record<string, string>,
      payload: unknown = {},
      operation = 'artifacts.list'
    ) =>
      app.inject({
        method: 'POST',
        url: `/api/agent/artifacts/${operation}`,
        headers,
        payload: payload as object
      })
    // A request from the network: no loopback socket, an allowed Host, no device cookie.
    const remote = { host: 'lan.test', authorization }
    const remoteOptions = { remoteAddress: '192.168.1.20' }

    for (const bad of [
      undefined,
      'Bearer ',
      'Bearer ' + 'a'.repeat(64),
      'Bearer ' + 'g'.repeat(64),
      'Bearer ' + authorization.slice(7, -1),
      'Basic ' + authorization.slice(7)
    ]) {
      const denied = await bridge(
        bad === undefined ? {} : { authorization: bad }
      )
      assert.equal(denied.statusCode, 403, String(bad))
    }

    const lan = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/artifacts.list',
      headers: remote,
      payload: {},
      ...remoteOptions
    })
    assert.equal(lan.statusCode, 200, lan.body)
    const lanNoKey = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/artifacts.list',
      headers: { host: 'lan.test' },
      payload: {},
      ...remoteOptions
    })
    assert.equal(lanNoKey.statusCode, 403)

    // The same key must not unlock any other API for a request from the network.
    for (const url of [
      '/api/agent/sessions',
      '/api/devices',
      '/api/reviews',
      '/api/agent/artifacts/artifacts.list'
    ]) {
      const other = await app.inject({
        method: 'GET',
        url,
        headers: remote,
        ...remoteOptions
      })
      assert.ok(
        [401, 404].includes(other.statusCode),
        `${url} ${other.statusCode}`
      )
    }
    const otherPost = await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      headers: remote,
      payload: { presetId: 'fake' },
      ...remoteOptions
    })
    assert.equal(otherPost.statusCode, 401)

    // This real session key reaches the MCP bridge but never the user transition routes.
    const artifactId = randomUUID()
    const transitionRoutes = [
      ['GET', `/api/artifacts/${artifactId}/transitions`, undefined],
      [
        'POST',
        `/api/artifacts/${artifactId}/transition-previews`,
        { targetStatus: 'archived' }
      ],
      ['GET', `/api/artifacts/${artifactId}/transition-operations`, undefined],
      [
        'POST',
        '/api/artifact-transition-operations',
        { previewId: artifactId, presetId: 'fake', requestId: 'key-only' }
      ],
      ['GET', `/api/artifact-transition-operations/${artifactId}`, undefined],
      [
        'POST',
        `/api/artifact-transition-operations/${artifactId}/cancel`,
        undefined
      ]
    ] as const
    for (const [method, url, payload] of transitionRoutes) {
      const denied = await app.inject({
        method,
        url,
        headers: remote,
        ...remoteOptions,
        ...(payload ? { payload } : {})
      })
      assert.equal(denied.statusCode, 401, `${method} ${url}: ${denied.body}`)
    }

    // The server sets the actor; the request cannot override it.
    for (const [operation, payload] of [
      [
        'artifacts.create',
        {
          requestId: 'actor',
          body: 'x',
          metadata: { title: 'T', tags: [] },
          actor: { kind: 'user', id: 'someone' }
        }
      ],
      [
        'tasks.create',
        {
          requestId: 'actor-task',
          input: { title: 'T', state: 'open', externalUrl: null },
          userRequested: true
        }
      ]
    ] as const) {
      const rejected = await bridge({ authorization }, payload, operation)
      assert.equal(rejected.statusCode, 400, operation)
    }
    const first = await bridge(
      { authorization },
      {
        requestId: 'retry',
        body: 'once',
        metadata: { title: 'Retry', tags: [] }
      },
      'artifacts.create'
    )
    const second = await bridge(
      { authorization },
      {
        requestId: 'retry',
        body: 'once',
        metadata: { title: 'Retry', tags: [] }
      },
      'artifacts.create'
    )
    assert.equal(first.statusCode, 200, first.body)
    assert.equal(second.statusCode, 200, second.body)
    assert.equal(first.json().id, second.json().id)
    const created = storage.get(first.json().id)
    const events = storage.history(created.id).items
    assert.ok(events.length > 0)
    for (const event of events) {
      assert.deepEqual(event.actor, { kind: 'agent', id: sessionId })
    }

    // A key revoked between the access hook and the handler never writes.
    // The server also destroys the registered request, so the call may fail at the socket.
    const before = storage.list().items.length
    const raced = await bridge(
      { authorization, 'x-revoke': '1' },
      {
        requestId: 'raced',
        body: 'late',
        metadata: { title: 'Late', tags: [] }
      },
      'artifacts.create'
    ).then(
      response => response.statusCode,
      () => 'reset'
    )
    assert.notEqual(raced, 200)
    assert.equal(storage.list().items.length, before)
  }
)

test(
  'change_sets.preview gives an agent the versions that change_sets.propose requires',
  { timeout: 30_000 },
  async t => {
    const { app, storage } = setup(t)
    const { authorization } = await startSession(app)
    const [artifact] = storage.list().items
    const changeSet = {
      storeId: storage.storeId,
      command: 'archive',
      subjectIds: [artifact.id],
      expectedVersions: [],
      relationChanges: [],
      targetStatuses: [{ artifactId: artifact.id, status: 'archived' }],
      supplementDispositions: [],
      reason: 'Archive through the agent bridge'
    }
    const bridge = (operation: string, payload: object, headers = {}) =>
      app.inject({
        method: 'POST',
        url: `/api/agent/artifacts/${operation}`,
        headers: { authorization, ...headers },
        payload
      })
    const withoutKey = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/change_sets.preview',
      payload: changeSet
    })
    assert.equal(withoutKey.statusCode, 403)
    const preview = await bridge('change_sets.preview', changeSet)
    assert.equal(preview.statusCode, 200, preview.body)
    const body = preview.json()
    assert.deepEqual(body.expectedVersions, [
      { id: artifact.id, version: artifact.metadataVersion }
    ])
    assert.deepEqual(
      body.errors.map((item: { code: string }) => item.code),
      ['missing_expected_version']
    )
    // Preview saves nothing; propose with its versions succeeds at once.
    const proposed = await bridge('change_sets.propose', {
      requestId: 'preview-then-propose',
      changeSet: { ...changeSet, expectedVersions: body.expectedVersions }
    })
    assert.equal(proposed.statusCode, 200, proposed.body)
  }
)

test(
  'a server on a pipe gives the agent session a clear error instead of silent missing tools',
  { timeout: 30_000 },
  async t => {
    const { app } = setup(t)
    const dir = mkdtempSync(join(tmpdir(), 'ght-pipe-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    await app.listen({ path: join(dir, 'server.sock') })
    const created = await app.inject({
      method: 'POST',
      url: '/api/agent/sessions',
      payload: { presetId: 'fake' }
    })
    assert.equal(created.statusCode, 201, created.body)
    const id = created.json<{ id: string }>().id
    let state: { status: string; error: string | null } = {
      status: 'starting',
      error: null
    }
    const deadline = Date.now() + 20_000
    while (state.status === 'starting' && Date.now() < deadline) {
      await delay(20)
      state = (await app.inject(`/api/agent/sessions/${id}`)).json()
    }
    assert.notEqual(state.status, 'ready')
    assert.match(state.error ?? '', /need a TCP address/)
  }
)

test(
  'removed artifact reviews are absent from actual MCP tools and HTTP while code reviews remain',
  { timeout: 30000 },
  async t => {
    const { app } = setup(t)
    const { url, authorization } = await startSession(app)
    const client = new Client({
      name: 'without-artifact-reviews',
      version: '1.0.0'
    })
    t.after(() => client.close())
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          process.env.GITHUMAN_TEST_MCP_ENTRY ?? CLI_ENTRY,
          'mcp',
          '--stdio'
        ],
        env: {
          [ARTIFACT_AGENT_URL_ENV]: `${url}/`,
          [ARTIFACT_AGENT_KEY_ENV]: authorization.slice('Bearer '.length)
        },
        stderr: 'pipe'
      })
    )
    const tools = (await client.listTools()).tools
    assert.ok(tools.some(tool => tool.name === 'change_sets_propose'))
    assert.ok(tools.some(tool => tool.name === 'change_sets_preview'))
    assert.ok(!tools.some(tool => tool.name.startsWith('reviews_')))
    assert.ok(
      !JSON.stringify(
        tools.find(tool => tool.name === 'change_sets_propose')!.inputSchema
      ).includes('submit_review')
    )
    const removed = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/reviews.comment',
      headers: { authorization },
      payload: {}
    })
    assert.equal(removed.statusCode, 400, removed.body)
    assert.match(removed.body, /unavailable/)
    for (const path of [
      '/api/artifact-threads/' + randomUUID() + '/comments',
      '/api/artifact-review-actions'
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: path,
        payload: {}
      })
      assert.equal(response.statusCode, 404, response.body)
    }
    const codeReviews = await app.inject('/api/reviews?branch=main')
    assert.equal(codeReviews.statusCode, 200, codeReviews.body)
  }
)

test(
  'only the requesting live agent can retrieve its user-approved action grant',
  { timeout: 30000 },
  async t => {
    let now = Date.now()
    const { app, storage, db } = setup(t, () => now)
    const { authorization, sessionId } = await startSession(app)
    const user = { kind: 'user' as const, id: 'local' }
    const document = storage.create(
      {
        requestId: 'status-document',
        body: 'Review',
        metadata: { title: 'Status', tags: [] }
      },
      user
    )
    const proposal = storage.lifecycle.propose(
      {
        requestId: 'status-proposal',
        changeSet: {
          storeId: storage.storeId,
          command: 'accept',
          subjectIds: [document.id],
          expectedVersions: [
            { id: document.id, version: document.metadataVersion }
          ],
          relationChanges: [],
          targetStatuses: [{ artifactId: document.id, status: 'accepted' }],
          supplementDispositions: [],
          reason: 'Grant ownership'
        }
      },
      user
    )
    const prepared = storage.lifecycle.prepare(proposal.id, proposal.version)
    storage.lifecycle.repository.appendValidation({
      ...prepared,
      state: 'pass'
    })
    const action = {
      kind: 'lifecycle' as const,
      changeSetId: proposal.id,
      version: proposal.version,
      validationId: prepared.id
    }
    const requested = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/actions.request',
      headers: { authorization },
      payload: action
    })
    assert.equal(requested.statusCode, 200, requested.body)
    const id = requested.json().id
    const status = () =>
      app.inject({
        method: 'POST',
        url: '/api/agent/artifacts/actions.status',
        headers: { authorization },
        payload: { id }
      })
    assert.equal((await status()).json().authorizationId, null)
    const approved = await app.inject({
      method: 'POST',
      url: `/api/artifact-actions/${id}/approve`,
      payload: { sourceUserRequestId: 'explicit-status-approval' }
    })
    assert.equal(approved.statusCode, 200, approved.body)
    const read = await status()
    assert.equal(read.statusCode, 200, read.body)
    assert.equal(read.json().state, 'authorized')
    assert.equal(read.json().authorizationId, approved.json().authorizationId)
    assert.throws(() =>
      storage.lifecycle.authorization.status(id, 'another-session')
    )
    const inspection = await app.inject(`/api/artifact-actions/${id}`)
    assert.equal(inspection.json().canExecute, false)
    assert.equal(inspection.json().authorizationId, null)
    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/artifact-actions/${id}`
    })
    assert.equal(revoked.statusCode, 200, revoked.body)
    // The requester sees that the user rejected the request, not a bare "not found".
    const afterRevoke = await status()
    assert.equal(afterRevoke.statusCode, 200, afterRevoke.body)
    assert.equal(afterRevoke.json().state, 'revoked')
    assert.equal(afterRevoke.json().authorizationId, null)
    // Another session learns nothing about a request that is not its own.
    assert.throws(() =>
      storage.lifecycle.authorization.status(id, 'another-session')
    )
    assert.throws(() =>
      storage.lifecycle.authorization.assert(
        approved.json().authorizationId,
        sessionId,
        action
      )
    )

    const expiring = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/actions.request',
      headers: { authorization },
      payload: action
    })
    assert.equal(expiring.statusCode, 200, expiring.body)
    const expiringId = expiring.json().id
    now = expiring.json().expiresAt + 1
    storage.pollChanges()
    const expired = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/actions.status',
      headers: { authorization },
      payload: { id: expiringId }
    })
    assert.equal(expired.json().state, 'expired')

    const next = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/actions.request',
      headers: { authorization },
      payload: action
    })
    assert.equal(next.statusCode, 200, next.body)
    const nextApproval = await app.inject({
      method: 'POST',
      url: `/api/artifact-actions/${next.json().id}/approve`,
      payload: { sourceUserRequestId: 'explicit-commit-approval' }
    })
    assert.equal(nextApproval.statusCode, 200, nextApproval.body)
    const commit = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/change_sets.commit',
      headers: { authorization },
      payload: {
        id: proposal.id,
        requestId: 'notification-commit',
        version: proposal.version,
        validationId: prepared.id,
        authorizationId: nextApproval.json().authorizationId
      }
    })
    assert.equal(commit.statusCode, 200, commit.body)
    const repository = new BusRepository(db)
    const deadline = Date.now() + 10000
    while (repository.count(sessionId)) {
      assert.ok(Date.now() < deadline)
      await delay(20)
    }
    const delivered = db
      .prepare(
        "SELECT json_extract(body, '$.state') AS state, status FROM bus_messages WHERE recipient_session_id=? ORDER BY seq"
      )
      .all(sessionId)
    assert.deepEqual(
      delivered.map(row => [row.state, row.status]),
      [
        ['authorized', 'delivered'],
        ['revoked', 'delivered'],
        ['expired', 'delivered'],
        ['authorized', 'delivered']
      ]
    )
    // A user decision starts a new chain; an automatic event continues the last one.
    const chains = db
      .prepare(
        "SELECT json_extract(body, '$.state') AS state, chain_id AS chainId, hop FROM bus_messages WHERE recipient_session_id=? ORDER BY seq"
      )
      .all(sessionId) as { state: string; chainId: string; hop: number }[]
    assert.equal(chains[0].hop, 1)
    assert.equal(chains[1].hop, 1)
    assert.notEqual(chains[1].chainId, chains[0].chainId)
    // Which turn ran last depends on timing; the expiry continues one of them.
    assert.ok(
      [chains[0].chainId, chains[1].chainId].includes(chains[2].chainId)
    )
    assert.equal(chains[2].hop, 2)
    assert.equal(chains[3].hop, 1)
    assert.notEqual(chains[3].chainId, chains[2].chainId)
  }
)

test('MCP updates metadata with server actor, version checks and intact original content', async t => {
  const { app, storage } = setup(t)
  const { url, authorization, sessionId } = await startSession(app)
  const client = new Client({ name: 'metadata-test', version: '1.0.0' })
  t.after(() => client.close())
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [CLI_ENTRY, 'mcp', '--stdio'],
      env: {
        [ARTIFACT_AGENT_URL_ENV]: `${url}/`,
        [ARTIFACT_AGENT_KEY_ENV]: authorization.slice('Bearer '.length)
      },
      stderr: 'pipe'
    })
  )
  assert.ok(
    (await client.listTools()).tools.some(
      tool => tool.name === 'artifacts_update_metadata'
    )
  )
  const first = storage.list().items[0]
  const original = storage.readContent(first.id).text
  const args = {
    id: first.id,
    requestId: 'metadata-mcp',
    expectedVersion: first.metadataVersion,
    metadata: {
      title: 'Clean title',
      tags: first.tags,
      sourcePath: 'legacy/document.md'
    }
  }
  const result = await client.callTool({
    name: 'artifacts_update_metadata',
    arguments: args
  })
  assert.notEqual(result.isError, true, JSON.stringify(result.content))
  const current = storage.get(first.id)
  assert.deepEqual(result.structuredContent, { ...current, busUnread: 0 })
  assert.equal(current.title, args.metadata.title)
  assert.equal(current.sourcePath, args.metadata.sourcePath)
  assert.equal(current.sha256, first.sha256)
  assert.equal(storage.readContent(first.id).text, original)
  assert.deepEqual(storage.history(first.id).items.at(-1)!.actor, {
    kind: 'agent',
    id: sessionId
  })
  assert.deepEqual(
    (await app.inject(`/api/artifacts/${first.id}`)).json(),
    current
  )
  assert.equal(
    (await app.inject(`/api/artifacts/${first.id}/history`)).json().items.at(-1)
      .metadata.sourcePath,
    args.metadata.sourcePath
  )
  assert.deepEqual(
    (
      await client.callTool({
        name: 'artifacts_update_metadata',
        arguments: args
      })
    ).structuredContent,
    { ...current, busUnread: 0 }
  )
  const conflict = await client.callTool({
    name: 'artifacts_update_metadata',
    arguments: { ...args, requestId: 'stale-metadata-mcp' }
  })
  assert.equal(conflict.isError, true)
  assert.equal(
    (conflict.structuredContent as { statusCode: number }).statusCode,
    409
  )
  const imported = storage.create(
    {
      requestId: 'imported-source',
      body: 'Imported body',
      metadata: { title: 'Imported [old/file.md]', tags: [] }
    },
    { kind: 'user', id: 'test-import' }
  )
  const manifest = { documents: [{ path: 'old/file.md', artifact: imported }] }
  assert.deepEqual(await migrateArtifactSourcePaths(client, manifest), {
    total: 1,
    pending: 1,
    skipped: 0,
    applied: 0
  })
  assert.equal(storage.get(imported.id).metadataVersion, 1)
  await assert.rejects(
    migrateArtifactSourcePaths(
      client,
      {
        documents: [
          ...manifest.documents,
          {
            path: 'different.md',
            artifact: { ...first, title: 'Other [different.md]' }
          }
        ]
      },
      true
    ),
    /Title edited since import/
  )
  assert.equal(storage.get(imported.id).metadataVersion, 1)
  assert.deepEqual(await migrateArtifactSourcePaths(client, manifest, true), {
    total: 1,
    pending: 1,
    skipped: 0,
    applied: 1
  })
  assert.deepEqual(await migrateArtifactSourcePaths(client, manifest, true), {
    total: 1,
    pending: 0,
    skipped: 1,
    applied: 0
  })
  const migrated = storage.get(imported.id)
  assert.equal(migrated.title, 'Imported')
  assert.equal(migrated.sourcePath, 'old/file.md')
  assert.equal(migrated.sha256, imported.sha256)
  const spoof = await client.callTool({
    name: 'artifacts_update_metadata',
    arguments: { ...args, actor: { kind: 'system', id: 'spoof' } }
  })
  assert.equal(spoof.isError, true)
})

test(
  'ACP task activation selects this chat, inherits in the same response and keeps create-only and ambiguous requests unselected',
  { timeout: 30000 },
  async t => {
    const { app, storage } = setup(t, undefined, undefined, {
      ...PRESET,
      args: [
        join(
          import.meta.dirname,
          '../fixtures/fake-acp-task-activation-agent.ts'
        )
      ]
    })
    const { sessionId, authorization } = await startSession(app)
    const original = storage.tasks.create(
      'original',
      { title: 'Original', externalUrl: null, state: 'open' },
      { kind: 'user', id: 'local' }
    )
    const prompt = async (payload: Record<string, unknown>) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/agent/sessions/${sessionId}/prompt`,
        payload: { text: JSON.stringify(payload) }
      })
      assert.equal(res.statusCode, 202, res.body)
      const deadline = Date.now() + 15000
      let state
      do {
        await delay(20)
        state = (await app.inject(`/api/agent/sessions/${sessionId}`)).json<{
          status: string
        }>()
      } while (state.status === 'busy' && Date.now() < deadline)
      assert.equal(state.status, 'ready')
    }
    await prompt({ requestId: 'activate-existing', taskId: original.id })
    assert.deepEqual(storage.tasks.assignment(sessionId).taskIds, [original.id])
    assert.deepEqual(
      storage
        .list()
        .items.find(item => item.title === 'activate-existing-inherited')
        ?.taskIds,
      [original.id]
    )
    await prompt({ requestId: 'new-active', mode: 'create_and_activate' })
    const selected = storage.tasks.assignment(sessionId)
    const created = storage.tasks
      .list()
      .items.find(item => item.title === 'new-active')!
    assert.deepEqual(selected.taskIds, [created.id])
    assert.deepEqual(
      storage.list().items.find(item => item.title === 'new-active-inherited')
        ?.taskIds,
      [created.id]
    )
    assert.deepEqual(
      storage.list().items.find(item => item.title === 'new-active-general')
        ?.taskIds,
      []
    )
    const artifacts = storage.list().items.length
    const taskCount = storage.tasks.list().items.length
    await prompt({ requestId: 'backlog', mode: 'create_only' })
    await prompt({ requestId: 'ambiguous', mode: 'ambiguous' })
    assert.equal(storage.tasks.list().items.length, taskCount + 3)
    assert.deepEqual(storage.tasks.assignment(sessionId), selected)
    assert.equal(storage.list().items.length, artifacts)
    for (const operation of [
      'tasks.get_context',
      'tasks.activate',
      'tasks.create_and_activate'
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/agent/artifacts/' + operation,
        headers: { authorization },
        payload: { actor: { kind: 'user', id: 'spoof' }, sessionId: 'foreign' }
      })
      assert.equal(response.statusCode, 400, operation)
    }
    const own = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/tasks.get_context',
      headers: { authorization },
      payload: {}
    })
    assert.equal(own.statusCode, 200, own.body)
    assert.equal(own.json().turnId, null)
    assert.equal(own.json().sessionId, sessionId)
  }
)

test(
  'tasks.list passes tag filters from the MCP schema to storage',
  { timeout: 30_000 },
  async t => {
    const { app, storage } = setup(t)
    const { authorization } = await startSession(app)
    const actor = { kind: 'user' as const, id: 'local' }
    for (const [title, tags] of [
      ['tagged', ['x']],
      ['plain', []]
    ] as const) {
      storage.tasks.create(
        'task-' + title,
        { title, externalUrl: null, state: 'open', tags: [...tags] },
        actor
      )
    }
    const response = await app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/tasks.list',
      headers: { authorization },
      payload: { tags: ['x'], tagMode: 'all' }
    })
    assert.equal(response.statusCode, 200, response.body)
    assert.deepEqual(
      response.json().items.map((item: { title: string }) => item.title),
      ['tagged']
    )
  }
)

test('both MCP journal readers return the complete response usage', async t => {
  const { app, storage } = setup(t)
  const { authorization } = await startSession(app)
  const task = storage.tasks.create(
    'usage-task',
    { title: 'Usage', state: 'open' },
    { kind: 'user', id: 'local' }
  )
  const tokens = {
    totalTokens: 60,
    inputTokens: 20,
    outputTokens: 10,
    thoughtTokens: 4,
    cachedReadTokens: 25,
    cachedWriteTokens: 5
  }
  const usage = {
    tokens,
    byModel: [{ model: 'm1', tokens }],
    cost: { amount: 0.05, sessionTotal: 0.35, currency: 'USD' },
    context: { used: 1500, size: 200000 }
  }
  storage.journal.recordTurn(
    {
      turnId: 'usage-turn',
      sessionId: 'usage-session',
      assignmentVersion: 1,
      taskIds: [task.id]
    },
    'finished',
    undefined,
    usage
  )
  const { storeId } = storage
  const responses = await Promise.all([
    app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/tasks.journal_list',
      headers: { authorization },
      payload: { storeId, taskId: task.id }
    }),
    app.inject({
      method: 'POST',
      url: '/api/agent/artifacts/sessions.journal_list',
      headers: { authorization },
      payload: { storeId, sessionId: 'usage-session' }
    })
  ])
  for (const response of responses) {
    assert.equal(response.statusCode, 200, response.body)
    assert.deepEqual(response.json().items[0].usage, usage)
  }
})

test('MCP reads an exact persisted session journal without a selected task', async t => {
  const { app, storage } = setup(t)
  const { authorization } = await startSession(app)
  storage.journal.fact(null, 'source-1', 'agent_event', 'Saved source event', {
    sessionId: 'closed-source'
  })
  storage.journal.fact(null, 'foreign-1', 'agent_event', 'Foreign event', {
    sessionId: 'closed-source-other'
  })
  const read = await app.inject({
    method: 'POST',
    url: '/api/agent/artifacts/sessions.journal_list',
    headers: { authorization },
    payload: { storeId: storage.storeId, sessionId: 'closed-source' }
  })
  assert.equal(read.statusCode, 200, read.body)
  assert.equal(read.json().items.length, 1)
  assert.equal(read.json().items[0].body, 'Saved source event')
  const wrongStore = await app.inject({
    method: 'POST',
    url: '/api/agent/artifacts/sessions.journal_list',
    headers: { authorization },
    payload: { storeId: 'wrong', sessionId: 'closed-source' }
  })
  assert.equal(wrongStore.statusCode, 400)
})

test(
  'MCP validator choice is explicit, idempotent and cancellable',
  { timeout: 30_000 },
  async t => {
    let now = Date.now()
    const { app, storage } = setup(t, () => now, undefined, PRESET, [
      PRESET,
      {
        ...PRESET,
        id: 'templated',
        args: [join(import.meta.dirname, '../fixtures/fake-acp-agent.ts')],
        env: { FAKE_LEVELS: 'low,medium,high' }
      }
    ])
    const { authorization, sessionId } = await startSession(app)
    const [artifact] = storage.list().items
    const proposal = storage.lifecycle.propose(
      {
        requestId: 'validator-choice-proposal',
        changeSet: {
          storeId: storage.storeId,
          command: 'archive',
          subjectIds: [artifact.id],
          expectedVersions: [
            { id: artifact.id, version: artifact.metadataVersion }
          ],
          relationChanges: [],
          targetStatuses: [{ artifactId: artifact.id, status: 'archived' }],
          supplementDispositions: [],
          reason: 'Validator selection test'
        }
      },
      { kind: 'user', id: 'local' }
    )
    const bridge = (operation: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: `/api/agent/artifacts/${operation}`,
        headers: { authorization },
        payload
      })
    const decide = (id: string, choice: { presetId: string } | null) =>
      app.inject({
        method: 'POST',
        url: `/api/artifact-validator-choices/${id}`,
        payload: { choice }
      })

    const first = storage.lifecycle.prepare(proposal.id, proposal.version)
    const requested = await bridge('validations.start', {
      id: first.id,
      presetId: 'fake'
    })
    assert.equal(requested.statusCode, 200, requested.body)
    assert.equal(requested.json().state, 'awaiting_selection')
    assert.equal(requested.json().validatorSessionId, null)
    const repeated = await bridge('validations.start', { id: first.id })
    assert.equal(repeated.json().choiceId, requested.json().choiceId)
    const list = await app.inject('/api/artifact-validator-choices')
    assert.equal(list.statusCode, 200, list.body)
    const [choice] = list.json()
    assert.equal(choice.id, requested.json().choiceId)
    assert.equal(choice.presetId, 'fake')
    assert.equal(choice.sessionId, sessionId)
    const cancelled = await decide(choice.id, null)
    assert.equal(cancelled.statusCode, 200, cancelled.body)
    assert.equal(
      (await bridge('validations.get', { id: first.id })).json().state,
      'cancelled'
    )
    assert.equal(
      (await decide(choice.id, { presetId: 'fake' })).statusCode,
      409
    )

    const second = storage.lifecycle.prepare(proposal.id, proposal.version)
    const pending = await bridge('validations.start', { id: second.id })
    assert.equal(pending.json().state, 'awaiting_selection')
    const started = await decide(pending.json().choiceId, { presetId: 'fake' })
    assert.equal(started.statusCode, 200, started.body)
    assert.equal(started.json().state, 'running')
    assert.ok(started.json().validatorSessionId)
    assert.equal(
      (await decide(pending.json().choiceId, { presetId: 'fake' })).statusCode,
      409
    )
    storage.lifecycle.jobs.cancel(second.id)

    const expiring = storage.lifecycle.prepare(proposal.id, proposal.version)
    const expiration = await bridge('validations.start', {
      id: expiring.id,
      presetId: 'unknown'
    })
    assert.equal(expiration.json().state, 'awaiting_selection')
    assert.equal(
      (await app.inject('/api/artifact-validator-choices')).json()[0].presetId,
      null
    )
    now = expiration.json().expiresAt
    const expired = await bridge('validations.get', { id: expiring.id })
    assert.equal(expired.json().state, 'cancelled')
    assert.match(expired.json().reason, /expired/)
    assert.equal(
      (await decide(expiration.json().choiceId, { presetId: 'fake' }))
        .statusCode,
      409
    )

    const setDefault = (modelId: string) =>
      app.inject({
        method: 'POST',
        url: '/api/agent/templates',
        payload: {
          name: modelId,
          presetId: 'templated',
          modelId,
          level: 'high',
          roles: ['DEFAULT_VALIDATOR']
        }
      })
    const broken = await setDefault('missing-model')
    assert.equal(broken.statusCode, 201, broken.body)
    const failed = storage.lifecycle.prepare(proposal.id, proposal.version)
    const starting = await bridge('validations.start', {
      id: failed.id,
      presetId: 'fake'
    })
    assert.equal(starting.json().state, 'running', starting.body)
    const until = Date.now() + 10_000
    let status = await bridge('validations.get', { id: failed.id })
    while (status.json().state === 'running' && Date.now() < until) {
      await delay(20)
      status = await bridge('validations.get', { id: failed.id })
    }
    assert.equal(status.json().state, 'awaiting_selection', status.body)
    assert.match(status.json().reason, /missing-model/)
    const choices = (await app.inject('/api/artifact-validator-choices')).json()
    assert.equal(choices[0].presetId, null)
    assert.equal((await decide(status.json().choiceId, null)).statusCode, 200)

    const assigned = await setDefault('m2')
    assert.equal(assigned.statusCode, 201, assigned.body)
    storage.lifecycle.jobs.setDebug(() => {})
    for (const legacy of [{}, { presetId: 'fake' }]) {
      const prepared = storage.lifecycle.prepare(proposal.id, proposal.version)
      const response = await bridge('validations.start', {
        id: prepared.id,
        ...legacy
      })
      assert.equal(response.json().state, 'running', response.body)
      const validatorId = response.json().validatorSessionId
      const deadline = Date.now() + 10_000
      let validator = (
        await app.inject(`/api/agent/sessions/${validatorId}`)
      ).json()
      while (validator.status === 'starting' && Date.now() < deadline) {
        await delay(20)
        validator = (
          await app.inject(`/api/agent/sessions/${validatorId}`)
        ).json()
      }
      assert.equal(validator.presetId, 'templated')
      assert.ok(
        ['ready', 'busy'].includes(validator.status),
        JSON.stringify(validator)
      )
      assert.deepEqual(
        (await app.inject('/api/artifact-validator-choices')).json(),
        []
      )
      storage.lifecycle.jobs.cancel(prepared.id)
    }
  }
)

test(
  'bus MCP preserves full bodies, counts unread on every tool and does not wake the recipient for a terminal message',
  { timeout: 30000 },
  async t => {
    const { app, storage } = setup(t)
    const [sender, recipient] = await startTwoSessions(app)
    const as =
      (authorization: string) => (operation: string, payload: object) =>
        app.inject({
          method: 'POST',
          url: `/api/agent/artifacts/${operation}`,
          headers: { authorization },
          payload
        })
    const send = as(sender.authorization)
    const call = as(recipient.authorization)
    const sessionId = recipient.sessionId
    for (const [path, payload] of [
      ['deliver', {}],
      ['chain-stop', { chainId: 'stopped', resume: true }]
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/agent/sessions/${sessionId}/inbox/${path}`,
        headers: {
          authorization: recipient.authorization,
          origin: 'https://other.invalid'
        },
        payload
      })
      assert.ok([401, 403].includes(response.statusCode), response.body)
    }
    const task = storage.tasks.create(
      'bus-task',
      { title: 'Bus task', state: 'open', externalUrl: null },
      { kind: 'user', id: 'local' }
    )
    storage.tasks.assignSession(
      sender.sessionId,
      { requestId: 'bus-assignment', expectedVersion: 0, taskIds: [task.id] },
      { kind: 'user', id: 'local' }
    )
    const listed = (await send('bus.list', {})).json()
    assert.deepEqual(
      listed.items.map((item: { sessionId: string }) => item.sessionId),
      [sessionId]
    )
    const self = await send('bus.send', {
      sessionId: sender.sessionId,
      requestId: 'self',
      type: 'message',
      body: 'hello'
    })
    assert.equal(self.statusCode, 400)
    assert.equal(self.json().code, 'GHT_BUS_SELF_MESSAGE')
    const body = 'я'.repeat(5000)
    const sent = await send('bus.send', {
      sessionId,
      requestId: 'message',
      type: 'result',
      body
    })
    assert.equal(sent.statusCode, 200, sent.body)
    const queued = sent.json()
    const replay = await send('bus.send', {
      sessionId,
      requestId: 'message',
      type: 'result',
      body
    })
    assert.equal(replay.json().replayed, true)
    const facts = storage.journal
      .list(task.id, { storeId: storage.storeId })
      .items.filter(entry => entry.eventType === 'bus_message')
    assert.equal(facts.length, 1)
    assert.ok(facts[0].body.includes(queued.message.id))
    assert.equal(queued.busUnread, 0)
    assert.equal(queued.message.truncated, true)
    assert.equal(queued.message.bodyBytes, Buffer.byteLength(body))
    const context = (await call('tasks.get_context', {})).json()
    assert.equal(context.busUnread, 1)
    const pending = (await call('bus.inbox_pending', {})).json()
    assert.equal(pending.items.length, 1)
    const full = await call('bus.inbox_read', { id: queued.message.uri })
    assert.equal(full.statusCode, 200, full.body)
    const { uri, truncated: _truncated, ...envelope } = queued.message
    assert.deepEqual(full.json(), {
      message: {
        ...envelope,
        body,
        status: 'delivered',
        deliveredAt: full.json().message.deliveredAt
      },
      uri,
      busUnread: 0
    })
    const web = await app.inject(`/api/agent/bus/messages/${queued.message.id}`)
    assert.equal(web.statusCode, 200)
    assert.equal(web.json().body, body)
    assert.equal(
      (await app.inject(`/api/agent/sessions/${sessionId}`)).json().status,
      'ready'
    )
    const asked = await send('bus.ask', {
      sessionId,
      requestId: 'question',
      body: 'question',
      timeoutMs: 60000
    })
    assert.equal(asked.statusCode, 200, asked.body)
    const question = asked.json().message
    assert.equal(question.type, 'ask')
    assert.equal(question.askState, 'waiting')
    const answerInput = {
      askId: question.id,
      requestId: 'answer',
      body: 'answer'
    }
    const wrong = await send('bus.reply', answerInput)
    assert.equal(wrong.statusCode, 409, wrong.body)
    const answered = await call('bus.reply', answerInput)
    assert.equal(answered.statusCode, 200, answered.body)
    assert.equal(answered.json().message.causationId, question.id)
    assert.equal((await call('bus.reply', answerInput)).json().replayed, true)
    const questionWeb = await app.inject(
      `/api/agent/bus/messages/${question.id}`
    )
    const {
      uri: _questionUri,
      truncated: _questionTruncated,
      ...questionEnvelope
    } = question
    assert.deepEqual(questionWeb.json(), {
      ...questionEnvelope,
      askState: 'answered',
      status: questionWeb.json().status,
      deliveredAt: questionWeb.json().deliveredAt
    } satisfies Record<string, unknown> & { uri?: string; truncated?: boolean })
  }
)

test(
  'a chat creates, reads and renames a wiki through the bridge but cannot set user-only fields',
  { timeout: 60_000 },
  async t => {
    const { app } = setup(t)
    const { authorization } = await startSession(app)
    const bridge = (operation: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: `/api/agent/artifacts/${operation}`,
        headers: { authorization },
        payload
      })
    for (const payload of [
      { requestId: 'w', name: 'W', language: 'en', instructions: 'x' },
      { requestId: 'w', name: 'W', language: 'en', newPageLimit: 2 },
      { requestId: 'w', name: 'W', language: 'fr' }
    ]) {
      assert.equal((await bridge('wiki.create', payload)).statusCode, 400)
    }
    const created = await bridge('wiki.create', {
      requestId: 'w',
      name: 'Agent wiki',
      description: 'from a chat',
      language: 'ru'
    })
    assert.equal(created.statusCode, 200, created.body)
    const wiki = created.json<{
      id: string
      newPageLimit: number
      instructions: string
    }>()
    assert.equal(wiki.newPageLimit, 8)
    assert.equal(wiki.instructions, '')
    const listed = (await bridge('wiki.list', {})).json<{
      wikis: { id: string }[]
    }>()
    assert.deepEqual(
      listed.wikis.map(item => item.id),
      [wiki.id]
    )
    const indexResponse = await bridge('wiki.get_page', {
      wikiId: wiki.id,
      slug: 'index'
    })
    assert.equal(indexResponse.statusCode, 200, indexResponse.body)
    const index = indexResponse.json<{ system: boolean }>()
    assert.equal(index.system, true)
    assert.equal(
      (
        await bridge('wiki.update', {
          wikiId: wiki.id,
          expectedRevision: 1,
          instructions: 'x'
        })
      ).statusCode,
      400
    )
    const renamed = await bridge('wiki.update', {
      wikiId: wiki.id,
      expectedRevision: 1,
      name: 'Renamed'
    })
    assert.equal(renamed.statusCode, 200, renamed.body)
    assert.equal(renamed.json<{ name: string }>().name, 'Renamed')
    const missing = await bridge('wiki.read_snapshot', {
      wikiId: wiki.id,
      file: 'none.md'
    })
    assert.equal(missing.statusCode, 404)
    assert.equal(
      (await bridge('wiki.search', { query: 'нет' })).statusCode,
      200
    )
  }
)

test(
  'UI bridge returns catalog, atomic receipts and prompt rejects stale actions',
  { timeout: 30000 },
  async t => {
    const { app } = setup(t)
    const { authorization, sessionId } = await startSession(app)
    const call = (operation: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/api/agent/artifacts/${operation}`,
        headers: { authorization },
        payload
      })
    const catalog = await call('ui.catalog', {})
    assert.equal(catalog.statusCode, 200, catalog.body)
    assert.match(catalog.json().instructions, /A2UI v1.0/)
    const created = await call('ui.render', {
      title: 'Form',
      messages: [
        {
          version: '1.0',
          createSurface: {
            surfaceId: 's',
            catalogId:
              'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        }
      ]
    })
    assert.equal(created.statusCode, 200, created.body)
    assert.equal(created.json().applied, true)
    const rejected = await call('ui.render', {
      messages: [
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 's',
            components: [{ id: 'root', component: 'Bad' }]
          }
        }
      ]
    })
    assert.equal(rejected.json().applied, false)
    const prompt = await app.inject({
      method: 'POST',
      url: `/api/agent/sessions/${sessionId}/prompt`,
      payload: {
        text: 'Action',
        context: [
          {
            kind: 'ui-action',
            surfaceId: 's',
            revision: 999,
            name: 'go',
            sourceComponentId: 'root',
            timestamp: new Date().toISOString(),
            context: {}
          }
        ]
      }
    })
    assert.equal(prompt.statusCode, 409, prompt.body)
  }
)

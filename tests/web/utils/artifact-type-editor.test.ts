import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiRequestError } from '@/api/client'
import type { ArtifactType, ArtifactTypeInput } from '@/api/types'
import {
  createArtifactTypeEditor,
  type ArtifactTypeEditorApi
} from '@/utils/artifact-type-editor'

const STORE = 'store'
const CONFLICT = new ApiRequestError(
  'Conflict text',
  409,
  'GHT_ARTIFACT_CONFLICT'
)
const NOT_FOUND = new ApiRequestError('Missing', 404, 'GHT_ARTIFACT_NOT_FOUND')

function type(patch: Partial<ArtifactType> = {}): ArtifactType {
  return {
    storeId: STORE,
    id: 'custom',
    label: 'Custom',
    active: true,
    version: 1,
    ...patch
  }
}

interface Call {
  kind: 'get' | 'create' | 'update'
  id: string
  requestId?: string
  expectedVersion?: number
  input?: ArtifactTypeInput
}

function settle(next: ArtifactType | Error | Promise<ArtifactType>) {
  return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
}

// Each handler answers one call in order: a value resolves, an Error rejects.
function harness(handlers: {
  get?: (() => ArtifactType | Error)[]
  write?: (() => ArtifactType | Error | Promise<ArtifactType>)[]
}) {
  const calls: Call[] = []
  const saved: ArtifactType[] = []
  const gets = [...(handlers.get ?? [])]
  const writes = [...(handlers.write ?? [])]
  const api: ArtifactTypeEditorApi = {
    type: id => {
      calls.push({ kind: 'get', id })
      const handler = gets.shift()
      return handler ? settle(handler()) : Promise.reject(NOT_FOUND)
    },
    createType: (id, input, requestId) => {
      calls.push({ kind: 'create', id, input, requestId })
      const handler = writes.shift()
      return handler ? settle(handler()) : Promise.reject(new Error('none'))
    },
    updateType: (id, expectedVersion, input, requestId) => {
      calls.push({ kind: 'update', id, expectedVersion, input, requestId })
      const handler = writes.shift()
      return handler ? settle(handler()) : Promise.reject(new Error('none'))
    }
  }
  const editor = createArtifactTypeEditor({
    storeId: STORE,
    api,
    saved: item => saved.push(item)
  })
  return { editor, calls, saved }
}
const writesOf = (calls: Call[]) => calls.filter(call => call.kind !== 'get')

test('a double submit sends one request and returns the same Promise', async () => {
  const { editor, calls } = harness({ write: [() => type()] })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  const first = editor.save()
  const second = editor.save()
  assert.equal(first, second)
  await first
  assert.equal(writesOf(calls).length, 1)
  assert.equal(editor.state.mode, 'edit')
  assert.equal(editor.state.busy, false)
})

test('the label is sent trimmed and a saved create turns into an edit', async () => {
  const { editor, calls, saved } = harness({
    write: [() => type({ label: 'Name' })]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: '  Name  ' })
  await editor.save()
  assert.deepEqual(calls[0]?.input, { label: 'Name', active: true })
  assert.equal(editor.state.base?.version, 1)
  assert.equal(editor.state.input.label, 'Name')
  assert.equal(saved.length, 1)
})

test('a retry after a network error keeps the request ID; a changed payload gets a new one', async () => {
  const { editor, calls } = harness({
    // The first check finds nothing, so the same request is sent again.
    get: [() => NOT_FOUND, () => NOT_FOUND],
    write: [
      () => new TypeError('network'),
      () => new TypeError('network'),
      () => type()
    ]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  assert.equal(editor.state.failure, 'network')
  assert.equal(editor.state.unknownOutcome, true)
  await editor.save()
  editor.edit({ label: 'Other' })
  await editor.save()
  const ids = writesOf(calls).map(call => call.requestId)
  assert.equal(ids[0], ids[1])
  assert.notEqual(ids[1], ids[2])
})

test('a lost response followed by an unchanged retry adopts the stored record', async () => {
  const { editor, calls, saved } = harness({
    get: [() => type()],
    write: [() => new TypeError('network')]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  await editor.save()
  assert.equal(writesOf(calls).length, 1)
  assert.equal(editor.state.failure, null)
  assert.equal(editor.state.unknownOutcome, false)
  assert.equal(saved.length, 1)
})

test('a lost response followed by an edit checks the record before a new request', async () => {
  const { editor, calls } = harness({
    get: [() => type()],
    write: [() => new TypeError('network'), () => type({ label: 'Changed' })]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  editor.edit({ label: 'Changed' })
  await editor.save()
  assert.deepEqual(
    calls.map(call => call.kind),
    ['create', 'get', 'update']
  )
  assert.equal(calls[2]?.expectedVersion, 1)
  assert.notEqual(calls[0]?.requestId, calls[2]?.requestId)
  assert.equal(editor.state.base?.label, 'Changed')
})

test('a lost response followed by another ID creates the new type and keeps the old record', async () => {
  const { editor, calls, saved } = harness({
    get: [() => type()],
    write: [
      () => new TypeError('network'),
      () => type({ id: 'custom2', label: 'Other' })
    ]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  editor.edit({ id: 'custom2', label: 'Other' })
  await editor.save()
  assert.deepEqual(
    calls.map(call => call.kind),
    ['create', 'get', 'create']
  )
  assert.equal(calls[2]?.id, 'custom2')
  assert.equal(saved.length, 2)
  assert.equal(editor.state.base?.id, 'custom2')
})

test('a lost edit that the server applied is recognised by the newer version', async () => {
  const { editor, calls } = harness({
    get: [() => type({ label: 'New', version: 2 })],
    write: [() => new TypeError('network')]
  })
  editor.startEdit(type())
  editor.edit({ label: 'New' })
  await editor.save()
  await editor.save()
  assert.equal(writesOf(calls).length, 1)
  assert.equal(editor.state.base?.version, 2)
})

test('409 on create with an existing record means the ID is taken and keeps the input', async () => {
  const { editor } = harness({
    get: [() => type()],
    write: [() => CONFLICT]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Mine' })
  await editor.save()
  assert.equal(editor.state.failure, 'idTaken')
  assert.equal(editor.state.error, 'Conflict text')
  assert.equal(editor.state.input.label, 'Mine')
  assert.equal(editor.state.mode, 'create')
  // The ID stays editable and clears the error.
  editor.edit({ id: 'custom2' })
  assert.equal(editor.state.failure, null)
})

test('409 on create without a record is a temporary error and retries with the same request ID', async () => {
  const { editor, calls } = harness({
    get: [() => NOT_FOUND],
    write: [() => CONFLICT, () => type()]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  assert.equal(editor.state.failure, 'other')
  await editor.save()
  const ids = writesOf(calls).map(call => call.requestId)
  assert.equal(ids[0], ids[1])
  assert.equal(editor.state.mode, 'edit')
})

test('409 on edit with a newer stored version blocks saving until reload', async () => {
  const { editor, calls } = harness({
    get: [
      () => type({ label: 'Remote', version: 2 }),
      () => type({ label: 'Remote', version: 2 })
    ],
    write: [() => CONFLICT]
  })
  editor.startEdit(type())
  editor.edit({ label: 'Mine' })
  await editor.save()
  assert.equal(editor.state.failure, 'versionConflict')
  assert.equal(editor.state.input.label, 'Mine')
  const before = calls.length
  await editor.save()
  assert.equal(calls.length, before)
  await editor.reload()
  assert.equal(editor.state.failure, null)
  assert.equal(editor.state.input.label, 'Remote')
  assert.equal(editor.state.base?.version, 2)
})

test('409 on edit with the same stored version is a temporary error', async () => {
  const { editor } = harness({
    get: [() => type()],
    write: [() => CONFLICT]
  })
  editor.startEdit(type())
  editor.edit({ label: 'Mine' })
  await editor.save()
  assert.equal(editor.state.failure, 'other')
  assert.equal(editor.state.error, 'Conflict text')
})

test('an old replay does not roll the form back', async () => {
  const { editor, saved } = harness({
    write: [() => type({ version: 2 })]
  })
  editor.startEdit(type({ version: 3 }))
  editor.edit({ label: 'Changed' })
  await editor.save()
  assert.equal(editor.state.base?.version, 3)
  assert.equal(saved.length, 0)
})

test('an answer from another store is refused', async () => {
  const { editor, saved } = harness({
    write: [() => type({ storeId: 'other' })]
  })
  editor.startCreate()
  editor.edit({ id: 'custom', label: 'Custom' })
  await editor.save()
  assert.equal(editor.state.failure, 'foreign')
  assert.equal(editor.state.mode, 'create')
  assert.equal(saved.length, 0)
})

test('a server event changes a clean form but only marks a dirty or busy form', async () => {
  const gate = Promise.withResolvers<ArtifactType>()
  const { editor } = harness({ write: [() => gate.promise] })
  editor.startEdit(type())
  editor.applyRemote(type({ label: 'Remote', version: 2 }))
  assert.equal(editor.state.input.label, 'Remote')
  assert.equal(editor.state.staleRemote, false)

  editor.edit({ label: 'Mine' })
  editor.applyRemote(type({ label: 'Remote 3', version: 3 }))
  assert.equal(editor.state.input.label, 'Mine')
  assert.equal(editor.state.staleRemote, true)
  assert.equal(editor.state.base?.version, 2)

  editor.startEdit(type())
  editor.edit({ active: false })
  const running = editor.save()
  assert.equal(editor.state.busy, true)
  assert.equal(editor.canClose.value, false)
  editor.applyRemote(type({ version: 2 }))
  assert.equal(editor.state.staleRemote, true)
  gate.resolve(type({ active: false, version: 2 }))
  await running
  assert.equal(editor.state.busy, false)
})

test('events of another type or store are ignored', () => {
  const { editor } = harness({})
  editor.startEdit(type())
  editor.applyRemote(type({ id: 'else', version: 5 }))
  editor.applyRemote(type({ storeId: 'other', version: 5 }))
  assert.equal(editor.state.staleRemote, false)
  assert.equal(editor.state.base?.version, 1)
})

test('the default type cannot be deactivated', async () => {
  const { editor, calls } = harness({})
  editor.startEdit(type({ id: 'generic', label: 'generic' }))
  editor.edit({ active: false })
  assert.equal(editor.issue.value, 'generic')
  await editor.save()
  assert.equal(editor.state.failure, 'invalid')
  assert.equal(calls.length, 0)
})

test('label and ID limits count UTF-16 units after trimming', () => {
  const { editor } = harness({})
  editor.startCreate()
  editor.edit({ id: 'custom', label: '   ' })
  assert.equal(editor.issue.value, 'label')
  editor.edit({ label: 'a'.repeat(256) })
  assert.equal(editor.issue.value, null)
  editor.edit({ label: ' ' + 'a'.repeat(256) + ' ' })
  assert.equal(editor.issue.value, null)
  editor.edit({ label: 'a'.repeat(257) })
  assert.equal(editor.issue.value, 'label')
  editor.edit({ label: 'ok', id: 'Custom' })
  assert.equal(editor.issue.value, 'id')
})

test('closing is refused while a save runs and the ID is fixed in edit mode', async () => {
  const gate = Promise.withResolvers<ArtifactType>()
  const { editor } = harness({ write: [() => gate.promise] })
  editor.startEdit(type())
  editor.edit({ id: 'other', label: 'Changed' })
  assert.equal(editor.state.id, 'custom')
  const running = editor.save()
  assert.equal(editor.canClose.value, false)
  editor.edit({ label: 'Ignored while busy' })
  assert.equal(editor.state.input.label, 'Changed')
  gate.resolve(type({ label: 'Changed', version: 2 }))
  await running
  assert.equal(editor.canClose.value, true)
})

test('a result that arrives after another type opened does not change the form', async () => {
  const gate = Promise.withResolvers<ArtifactType>()
  const { editor, saved } = harness({ write: [() => gate.promise] })
  editor.startEdit(type())
  editor.edit({ label: 'Changed' })
  const running = editor.save()
  editor.startEdit(type({ id: 'second', label: 'Second' }))
  gate.resolve(type({ label: 'Changed', version: 2 }))
  await running
  assert.equal(editor.state.id, 'second')
  assert.equal(editor.state.busy, false)
  assert.equal(saved.length, 0)
})

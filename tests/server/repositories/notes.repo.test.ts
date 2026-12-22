import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NotesRepository } from '../../../src/server/repositories/notes.repo.ts'
import { BadRequestError } from '../../../src/server/errors/http.ts'

test('folder archives reject malformed UUIDs before reading the filesystem', async () => {
  const repository = new NotesRepository('/unused-notes-uuid-test')
  for (const id of [
    '-'.repeat(36),
    'a'.repeat(36),
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-4000-7000-000000000001',
    '00000000-0000-4000-8000-000000000001\n'
  ]) {
    await assert.rejects(
      repository.archiveFolder('folder', id, 'fingerprint'),
      BadRequestError
    )
    await assert.rejects(
      repository.restoreFolder('folder', id, 'fingerprint'),
      BadRequestError
    )
  }
})

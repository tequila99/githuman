import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPromptBlocks } from '../../../../src/server/services/agent/context-builder.ts'
import { createTestDatabase } from '../../../../src/server/db/index.ts'

test('UI action context includes the server-owned surface title', async () => {
  const db = createTestDatabase()
  try {
    const blocks = await buildPromptBlocks(
      {
        text: 'Submit',
        context: [
          {
            kind: 'ui-action',
            surfaceId: 's',
            revision: 1,
            name: 'submit',
            sourceComponentId: 'root',
            timestamp: '2026-12-14T00:00:00Z',
            context: {}
          }
        ]
      },
      {
        db,
        repositoryPath: process.cwd(),
        embeddedContext: false,
        image: false,
        attachmentDir: '/tmp',
        uiSurfaceTitle: () => 'Customer form'
      }
    )
    assert.match(JSON.stringify(blocks), /Customer form/)
    assert.match(JSON.stringify(blocks), /Untrusted agent form data/)
  } finally {
    db.close()
  }
})

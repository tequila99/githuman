import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import {
  WikiRepository,
  type WikiPageRow
} from '../../../src/server/repositories/wiki.repo.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'

export async function graphFixture() {
  const root = await mkdtemp(join(tmpdir(), 'wiki-graph-'))
  const db = createTestDatabase()
  const service = new WikiService({ db, root, eventBus: createEventBus() })
  const wiki = await service.create(
    { requestId: 'graph', name: 'Graph', language: 'en' },
    'user'
  )
  const repo = new WikiRepository(db)
  for (const page of repo.pages(wiki.id)) repo.deletePage(wiki.id, page.slug)
  function put(
    slug: string,
    targets: string[] = [],
    extra: Partial<WikiPageRow> = {}
  ) {
    repo.putPage(
      wiki.id,
      {
        slug,
        title: slug,
        type: 'concept',
        system: false,
        valid: true,
        tags: [],
        sources: [],
        created: null,
        updated: null,
        errors: [],
        hash: 'h',
        bytes: 0,
        bodyChars: 0,
        ...extra
      },
      targets,
      null
    )
  }
  return {
    db,
    repo,
    service,
    wiki,
    put,
    async close() {
      await service.close()
      db.close()
      await rm(root, { recursive: true, force: true })
    }
  }
}

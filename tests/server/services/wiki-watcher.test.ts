import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { createEventBus } from '../../../src/server/event-bus.ts'
import { WikiService } from '../../../src/server/services/wiki/wiki.service.ts'
import { watchWikis } from '../../../src/server/services/wiki/wiki-watcher.service.ts'

const PAGE =
  '---\ntitle: P\ntype: concept\ntags: []\ncreated: 2026-12-01T00:00:00Z\nupdated: 2026-12-01T00:00:00Z\nsources: []\n---\nBody'

test('the watcher catches pages written before and after its first look at a wiki', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wiki-watch-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const service = new WikiService({
    db: createTestDatabase(),
    root,
    eventBus: createEventBus()
  })
  t.after(() => service.close())
  const wiki = await service.create(
    { requestId: 'r', name: 'W', language: 'en' },
    'user'
  )
  // Written before the watcher starts: only a rescan at first sight finds it.
  await writeFile(join(root, wiki.dirSlug, 'early.md'), PAGE)
  const changes: string[] = []
  const watcher = watchWikis(
    service,
    id => changes.push(id),
    error => assert.fail(String(error))
  )
  t.after(() => watcher.close())
  const deadline = Date.now() + 10_000
  while (
    !(await service.pages(wiki.id)).pages.some(page => page.slug === 'early')
  ) {
    assert.ok(Date.now() < deadline, 'early page is not projected')
    await delay(50)
  }
  await writeFile(join(root, wiki.dirSlug, 'late.md'), PAGE)
  while (
    changes.length < 2 ||
    !(await service.pages(wiki.id)).pages.some(page => page.slug === 'late')
  ) {
    assert.ok(
      Date.now() < deadline,
      'late page is not projected or its change is not reported'
    )
    await delay(50)
  }
  assert.ok(changes.every(id => id === wiki.id))
})

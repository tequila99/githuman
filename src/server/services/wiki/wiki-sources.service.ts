import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { WikiFilesRepository } from '../../repositories/wiki-files.repo.ts'
import type { WikiRow } from '../../repositories/wiki.repo.ts'
import type {
  WikiIngestRepository,
  WikiSourceRow
} from '../../repositories/wiki-ingest.repo.ts'
import type { WikiIngestReceipt } from '../../../shared/wiki/types.ts'
import { WikiInputError } from '../../errors/wiki.ts'
import { sha256Hex } from '../../utils/hash.ts'
import {
  WIKI_MAX_IMAGES,
  WIKI_RAW_DIR,
  WIKI_SOURCE_CHUNK_BYTES,
  WIKI_SOURCE_MAX_BYTES
} from '../../../shared/wiki/constants.ts'
import { slugify } from '../../../shared/wiki/slug.ts'
import { splitNote } from '../../../shared/notes/document.ts'
import { noteReferences } from '../../../shared/notes/references.ts'

export function skippedReceipt(source: WikiSourceRow): WikiIngestReceipt {
  return {
    sourceId: source.id,
    sourceFile: source.file,
    pagesCreated: [],
    pagesUpdated: [],
    backlinks: [],
    imagesSkipped: 0,
    logRotated: false
  }
}

export interface FrozenNote {
  storageId: string
  id: string
  path: string
  text: string
}

export interface StagedSource {
  id: string
  file: string
  hash: string
  text: string
  bytes: number
  images: { href: string; hash: string | null }[]
  imagesSkipped: number
}

/**
 * Freezes one note for an ingest operation and serves its staged text
 * (ADR 0151). The snapshot becomes visible in raw/ only after commit.
 */
export class WikiSourcesService {
  private readonly files: WikiFilesRepository
  private readonly ingest: WikiIngestRepository
  constructor(files: WikiFilesRepository, ingest: WikiIngestRepository) {
    this.files = files
    this.ingest = ingest
  }

  /** Builds the staged source of a note. Nothing is written to the wiki yet. */
  async stage(
    wiki: WikiRow | null,
    note: FrozenNote,
    at: Date
  ): Promise<StagedSource> {
    const bytes = Buffer.byteLength(note.text)
    if (!bytes || bytes > WIKI_SOURCE_MAX_BYTES) {
      throw new WikiInputError('The note must be 1 byte to 1 MiB.')
    }
    let body: string
    try {
      body = splitNote(note.text).body
    } catch {
      throw new WikiInputError('The note has invalid frontmatter.')
    }
    const hash = sha256Hex(note.text)
    const images = noteReferences(note.text)
      .filter(ref => ref.image)
      .map(ref => ref.href)
    const accepted = images.slice(0, WIKI_MAX_IMAGES)
    const text = snapshotText(
      {
        noteId: note.id,
        storageId: note.storageId,
        path: note.path,
        hash: sha256Hex(body),
        ingestedAt: at.toISOString()
      },
      body
    )
    const file = await this.fileName(wiki, note, at, text)
    return {
      id: randomUUID(),
      file,
      // The note text hash identifies the saved version for deduplication.
      hash,
      text,
      bytes,
      images: accepted.map(href => ({ href, hash: null })),
      imagesSkipped: images.length - accepted.length
    }
  }

  /**
   * Returns one UTF-8 chunk. Coverage grows only for contiguous reads.
   */
  read(
    operationId: string,
    source: StagedSource,
    offset: number,
    length = WIKI_SOURCE_CHUNK_BYTES
  ): { text: string; offset: number; nextOffset: number; total: number } {
    const buffer = Buffer.from(source.text, 'utf8')
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > buffer.length) {
      throw new WikiInputError('The source offset is outside the snapshot.')
    }
    const size = Math.min(
      Math.max(1, length),
      WIKI_SOURCE_CHUNK_BYTES,
      buffer.length - offset
    )
    const end = offset + size
    const covered = this.ingest.readUntil(operationId, source.id)
    if (offset <= covered) this.ingest.markRead(operationId, source.id, end)
    return {
      text: buffer.subarray(offset, end).toString('utf8'),
      offset,
      nextOffset: end,
      total: buffer.length
    }
  }

  private async fileName(
    wiki: WikiRow | null,
    note: FrozenNote,
    at: Date,
    text: string
  ): Promise<string> {
    const stem = noteName(note.path)
    const date = at.toISOString().slice(0, 10)
    if (!wiki) return `${date}-${stem}.md`
    const dir = join(this.files.dir(wiki.dirSlug), WIKI_RAW_DIR)
    for (let index = 0; ; index++) {
      const name = `${date}-${stem}${index ? `-${index + 1}` : ''}.md`
      const read = await this.files.read(join(dir, name))
      if (!read.ok) return name
      if (read.text === text) return name
    }
  }
}

/** Snapshot frontmatter marks the origin and a body hash for integrity. */
function snapshotText(source: Record<string, string>, body: string): string {
  return `---\n${stringify({ githuman_source: source }, { lineWidth: 0 })}---\n${body}`
}

function noteName(path: string): string {
  const base = (path.split('/').at(-1) ?? 'note')
    .replace(/\.md$/i, '')
    .slice(0, 35)
  return slugify(base) || 'note'
}

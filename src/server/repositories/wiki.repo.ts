import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite'
import { withSavepoint, type SyncCallback } from '../db/transaction.ts'
import type { WikiLanguage, WikiPageType } from '../../shared/wiki/types.ts'

export type WikiState =
  | 'provisioning'
  | 'active'
  | 'deleting'
  | 'recovery_required'

export interface WikiRow {
  id: string
  requestId: string
  requestDigest: string
  dirSlug: string
  name: string
  description: string
  language: WikiLanguage
  instructions: string
  newPageLimit: number
  revision: number
  state: WikiState
  createdAt: string
  updatedAt: string
}

/** Projection of one Markdown file of a wiki. */
export interface WikiPageRow {
  slug: string
  system: boolean
  valid: boolean
  title: string
  type: WikiPageType | null
  tags: string[]
  sources: string[]
  created: string | null
  updated: string | null
  errors: string[]
  hash: string
  bytes: number
  bodyChars: number
}

/** Normalized title and body for matching, original plain text for snippets. */
export interface WikiSearchDocument {
  title: string
  body: string
  plain: string
}

interface RawCatalogRow {
  id: string
  request_id: string
  request_digest: string
  dir_slug: string
  name: string
  description: string
  language: WikiLanguage
  instructions: string
  new_page_limit: number
  revision: number
  state: WikiState
  created_at: string
  updated_at: string
}

interface RawPageRow {
  slug: string
  system: number
  valid: number
  title: string
  type: WikiPageType | null
  tags: string
  sources: string
  created: string | null
  updated: string | null
  errors: string
  hash: string
  bytes: number
  body_chars: number
}

function catalogRow(row: RawCatalogRow): WikiRow {
  return {
    id: row.id,
    requestId: row.request_id,
    requestDigest: row.request_digest,
    dirSlug: row.dir_slug,
    name: row.name,
    description: row.description,
    language: row.language,
    instructions: row.instructions,
    newPageLimit: row.new_page_limit,
    revision: row.revision,
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function pageRow(row: RawPageRow): WikiPageRow {
  return {
    slug: row.slug,
    system: Boolean(row.system),
    valid: Boolean(row.valid),
    title: row.title,
    type: row.type,
    tags: JSON.parse(row.tags) as string[],
    sources: JSON.parse(row.sources) as string[],
    created: row.created,
    updated: row.updated,
    errors: JSON.parse(row.errors) as string[],
    hash: row.hash,
    bytes: row.bytes,
    bodyChars: row.body_chars
  }
}

export class WikiRepository {
  private readonly db: DatabaseSync
  private readonly statements = new Map<string, StatementSync>()
  readonly searchAvailable: boolean
  constructor(db: DatabaseSync) {
    this.db = db
    this.searchAvailable = Boolean(
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE name='wiki_search_trigrams'"
        )
        .get()
    )
  }
  private statement(sql: string): StatementSync {
    let prepared = this.statements.get(sql)
    if (!prepared) {
      prepared = this.db.prepare(sql)
      this.statements.set(sql, prepared)
    }
    return prepared
  }
  transaction<T>(run: SyncCallback<T>): T {
    return withSavepoint(this.db, run)
  }

  // Catalog

  all(): WikiRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_catalog ORDER BY name_key, id'
      ).all() as unknown as RawCatalogRow[]
    ).map(catalogRow)
  }
  get(id: string): WikiRow | undefined {
    const row = this.statement('SELECT * FROM wiki_catalog WHERE id=?').get(
      id
    ) as RawCatalogRow | undefined
    return row && catalogRow(row)
  }
  byRequest(requestId: string): WikiRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_catalog WHERE request_id=?'
    ).get(requestId) as RawCatalogRow | undefined
    return row && catalogRow(row)
  }
  nameTaken(nameKey: string, exceptId: string | null): boolean {
    return Boolean(
      this.statement(
        "SELECT 1 FROM wiki_catalog WHERE name_key=? AND state<>'deleting' AND id IS NOT ?"
      ).get(nameKey, exceptId)
    )
  }
  dirSlugs(): Set<string> {
    return new Set(
      (
        this.statement('SELECT dir_slug FROM wiki_catalog').all() as {
          dir_slug: string
        }[]
      ).map(row => row.dir_slug)
    )
  }
  insert(row: WikiRow, nameKey: string): void {
    this.statement(
      'INSERT INTO wiki_catalog(id,request_id,request_digest,dir_slug,name,name_key,description,language,instructions,new_page_limit,revision,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      row.id,
      row.requestId,
      row.requestDigest,
      row.dirSlug,
      row.name,
      nameKey,
      row.description,
      row.language,
      row.instructions,
      row.newPageLimit,
      row.revision,
      row.state,
      row.createdAt,
      row.updatedAt
    )
  }
  setState(id: string, state: WikiState): void {
    this.statement('UPDATE wiki_catalog SET state=? WHERE id=?').run(state, id)
  }
  /** Compare-and-set by revision. Returns false when the revision changed. */
  updateMetadata(
    id: string,
    expectedRevision: number,
    values: Pick<
      WikiRow,
      'name' | 'description' | 'instructions' | 'newPageLimit' | 'updatedAt'
    >,
    nameKey: string
  ): boolean {
    const result = this.statement(
      "UPDATE wiki_catalog SET name=?,name_key=?,description=?,instructions=?,new_page_limit=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND state='active'"
    ).run(
      values.name,
      nameKey,
      values.description,
      values.instructions,
      values.newPageLimit,
      values.updatedAt,
      id,
      expectedRevision
    )
    return Number(result.changes) === 1
  }
  /** Removes the catalog row and every projection of the wiki. */
  remove(id: string): void {
    this.transaction(() => {
      this.clearProjection(id)
      this.statement('DELETE FROM wiki_lint_reports WHERE wiki_id=?').run(id)
      this.statement('DELETE FROM wiki_checks WHERE wiki_id=?').run(id)
      this.statement('DELETE FROM wiki_catalog WHERE id=?').run(id)
    })
  }

  // Projection

  pages(wikiId: string): WikiPageRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_pages WHERE wiki_id=? ORDER BY system DESC, title COLLATE NOCASE, slug'
      ).all(wikiId) as unknown as RawPageRow[]
    ).map(pageRow)
  }
  page(wikiId: string, slug: string): WikiPageRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_pages WHERE wiki_id=? AND slug=?'
    ).get(wikiId, slug) as RawPageRow | undefined
    return row && pageRow(row)
  }
  pageCount(wikiId: string): number {
    return (
      this.statement(
        'SELECT COUNT(*) count FROM wiki_pages WHERE wiki_id=? AND system=0 AND valid=1'
      ).get(wikiId) as { count: number }
    ).count
  }
  /** Targets of every link, in source order. */
  links(wikiId: string): { source: string; target: string }[] {
    return this.statement(
      'SELECT source_slug source, target FROM wiki_links WHERE wiki_id=? ORDER BY source_slug, ordinal'
    ).all(wikiId) as { source: string; target: string }[]
  }
  outgoing(wikiId: string, slug: string): string[] {
    return (
      this.statement(
        'SELECT target FROM wiki_links WHERE wiki_id=? AND source_slug=? ORDER BY ordinal'
      ).all(wikiId, slug) as { target: string }[]
    ).map(row => row.target)
  }
  /** Valid ordinary pages that link to the target. */
  backlinks(wikiId: string, target: string): { slug: string; title: string }[] {
    return this.statement(
      'SELECT DISTINCT p.slug, p.title FROM wiki_links l JOIN wiki_pages p ON p.wiki_id=l.wiki_id AND p.slug=l.source_slug WHERE l.wiki_id=? AND l.target=? AND p.system=0 AND p.valid=1 AND p.slug<>? ORDER BY p.title COLLATE NOCASE, p.slug'
    ).all(wikiId, target, target) as { slug: string; title: string }[]
  }
  /**
   * Replaces the projection of one file. Search gets only valid ordinary pages.
   * Links of invalid files stay as a diagnostic graph.
   */
  putPage(
    wikiId: string,
    page: WikiPageRow,
    targets: string[],
    search: WikiSearchDocument | null
  ): void {
    this.transaction(() => {
      this.deletePage(wikiId, page.slug)
      this.statement(
        'INSERT INTO wiki_pages(wiki_id,slug,system,valid,title,type,tags,sources,created,updated,errors,hash,bytes,body_chars) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).run(
        wikiId,
        page.slug,
        Number(page.system),
        Number(page.valid),
        page.title,
        page.type,
        JSON.stringify(page.tags),
        JSON.stringify(page.sources),
        page.created,
        page.updated,
        JSON.stringify(page.errors),
        page.hash,
        page.bytes,
        page.bodyChars
      )
      targets.forEach((target, ordinal) => {
        this.statement('INSERT INTO wiki_links VALUES(?,?,?,?)').run(
          wikiId,
          page.slug,
          ordinal,
          target
        )
      })
      if (search) this.indexDocument(wikiId, page.slug, search)
    })
  }
  deletePage(wikiId: string, slug: string): void {
    this.statement('DELETE FROM wiki_pages WHERE wiki_id=? AND slug=?').run(
      wikiId,
      slug
    )
    this.statement(
      'DELETE FROM wiki_links WHERE wiki_id=? AND source_slug=?'
    ).run(wikiId, slug)
    this.removeDocument(wikiId, slug)
  }
  clearProjection(wikiId: string): void {
    for (const page of this.pages(wikiId)) this.deletePage(wikiId, page.slug)
  }

  // Search

  epoch(): number {
    return (
      this.statement(
        'SELECT epoch FROM wiki_search_epoch WHERE id=1'
      ).get() as {
        epoch: number
      }
    ).epoch
  }
  private changed(): void {
    this.statement(
      'UPDATE wiki_search_epoch SET epoch=epoch+1 WHERE id=1'
    ).run()
  }
  private indexDocument(
    wikiId: string,
    slug: string,
    document: WikiSearchDocument
  ): void {
    if (!this.searchAvailable) return
    const inserted = this.statement(
      'INSERT INTO wiki_search_documents(wiki_id,slug,title,body,plain) VALUES(?,?,?,?,?)'
    ).run(wikiId, slug, document.title, document.body, document.plain)
    const rowid = Number(inserted.lastInsertRowid)
    for (const table of ['wiki_search_fts', 'wiki_search_trigrams']) {
      this.statement(
        `INSERT INTO ${table}(rowid,title,body) VALUES(?,?,?)`
      ).run(rowid, document.title, document.body)
    }
    this.changed()
  }
  private removeDocument(wikiId: string, slug: string): void {
    if (!this.searchAvailable) return
    const old = this.statement(
      'SELECT rowid FROM wiki_search_documents WHERE wiki_id=? AND slug=?'
    ).get(wikiId, slug) as { rowid: number } | undefined
    if (!old) return
    for (const table of ['wiki_search_fts', 'wiki_search_trigrams']) {
      this.statement(`DELETE FROM ${table} WHERE rowid=?`).run(old.rowid)
    }
    this.statement('DELETE FROM wiki_search_documents WHERE rowid=?').run(
      old.rowid
    )
    this.changed()
  }
  /**
   * Ranked hits: exact substring (trigram, or LIKE for short text) first,
   * then word matches. Only active wikis take part.
   */
  search(
    normalized: string,
    wordExpression: string,
    wikiIds: readonly string[] | null,
    offset: number,
    limit: number
  ) {
    const hits: string[] = []
    const params: SQLInputValue[] = []
    if (Array.from(normalized).length >= 3) {
      hits.push(
        'SELECT rowid, bm25(wiki_search_trigrams, 5, 1) score, 0 tier FROM wiki_search_trigrams WHERE wiki_search_trigrams MATCH ?'
      )
      params.push('"' + normalized.replaceAll('"', '""') + '"')
    } else {
      const literal = '%' + normalized.replace(/[\\%_]/g, '\\$&') + '%'
      hits.push(
        "SELECT rowid, 0 score, 0 tier FROM wiki_search_documents WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'"
      )
      params.push(literal, literal)
    }
    if (wordExpression) {
      hits.push(
        'SELECT rowid, bm25(wiki_search_fts, 5, 1) score, 1 tier FROM wiki_search_fts WHERE wiki_search_fts MATCH ?'
      )
      params.push(wordExpression)
    }
    const where = ["c.state='active'"]
    if (wikiIds) {
      where.push('d.wiki_id IN (SELECT value FROM json_each(?))')
      params.push(JSON.stringify(wikiIds))
    }
    params.push(limit, offset)
    return this.statement(
      `WITH hits AS MATERIALIZED (${hits.join(' UNION ALL ')}), ranked AS (SELECT rowid, MIN(tier) tier, MIN(score) score FROM hits GROUP BY rowid) SELECT d.wiki_id wikiId, c.name wikiName, d.slug, p.title, p.type, d.plain FROM ranked h JOIN wiki_search_documents d ON d.rowid=h.rowid JOIN wiki_catalog c ON c.id=d.wiki_id JOIN wiki_pages p ON p.wiki_id=d.wiki_id AND p.slug=d.slug WHERE ${where.join(' AND ')} ORDER BY h.tier, h.score, d.wiki_id, d.slug LIMIT ? OFFSET ?`
    ).all(...params) as {
      wikiId: string
      wikiName: string
      slug: string
      title: string
      type: WikiPageType
      plain: string
    }[]
  }
}

import type { DatabaseSync } from 'node:sqlite'
import { probeArtifactSearch } from './artifact-search-migrations.ts'

// Stage 0151 adds recovery_required to the catalog states of stage 0150.
function ensureCatalogStates(db: DatabaseSync): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE name='wiki_catalog'")
    .get() as { sql: string } | undefined
  if (!row || row.sql.includes('recovery_required')) return
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE wiki_catalog_next (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      request_digest TEXT NOT NULL,
      dir_slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      description TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('en','ru')),
      instructions TEXT NOT NULL,
      new_page_limit INTEGER NOT NULL CHECK(new_page_limit >= 1),
      revision INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('provisioning','active','deleting','recovery_required')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO wiki_catalog_next SELECT * FROM wiki_catalog;
    DROP TABLE wiki_catalog;
    ALTER TABLE wiki_catalog_next RENAME TO wiki_catalog;
    CREATE UNIQUE INDEX wiki_catalog_name_key
      ON wiki_catalog(name_key) WHERE state <> 'deleting';
    COMMIT;
  `)
}

// Wiki tables of stage 0150 and the ingest catalog of stage 0151.
export function applyWikiMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS wiki_catalog (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      request_digest TEXT NOT NULL,
      dir_slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      description TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('en','ru')),
      instructions TEXT NOT NULL,
      new_page_limit INTEGER NOT NULL CHECK(new_page_limit >= 1),
      revision INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('provisioning','active','deleting','recovery_required')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS wiki_catalog_name_key
      ON wiki_catalog(name_key) WHERE state <> 'deleting';
    CREATE TABLE IF NOT EXISTS wiki_pages (
      wiki_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      system INTEGER NOT NULL,
      valid INTEGER NOT NULL,
      title TEXT NOT NULL,
      type TEXT,
      tags TEXT NOT NULL,
      sources TEXT NOT NULL,
      created TEXT,
      updated TEXT,
      errors TEXT NOT NULL,
      hash TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      body_chars INTEGER NOT NULL,
      PRIMARY KEY(wiki_id, slug)
    );
    CREATE TABLE IF NOT EXISTS wiki_links (
      wiki_id TEXT NOT NULL,
      source_slug TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      target TEXT NOT NULL,
      PRIMARY KEY(wiki_id, source_slug, ordinal)
    );
    CREATE INDEX IF NOT EXISTS wiki_links_target ON wiki_links(wiki_id, target);
    CREATE TABLE IF NOT EXISTS wiki_search_documents (
      rowid INTEGER PRIMARY KEY,
      wiki_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      plain TEXT NOT NULL,
      UNIQUE(wiki_id, slug)
    );
    CREATE TABLE IF NOT EXISTS wiki_search_epoch (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      epoch INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO wiki_search_epoch VALUES(1, 0);

    CREATE TABLE IF NOT EXISTS wiki_operations (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('route','ingest','query','lint','save_answer')),
      state TEXT NOT NULL CHECK(state IN ('awaiting_choice','awaiting_targets','queued','running','completed','failed','cancelled','interrupted')),
      phase TEXT NOT NULL,
      request_id TEXT NOT NULL UNIQUE,
      request_digest TEXT NOT NULL,
      wiki_ids TEXT NOT NULL,
      question TEXT,
      source_kind TEXT NOT NULL DEFAULT 'note',
      current_wiki_id TEXT,
      note_ref TEXT,
      source_id TEXT,
      source_origin_id TEXT,
      source_file TEXT,
      source_text TEXT,
      source_hash TEXT,
      source_note_path TEXT,
      preset_id TEXT,
      launch TEXT,
      session_id TEXT,
      requester TEXT,
      route_proposal TEXT,
      result TEXT,
      answer_text TEXT,
      answer_hash TEXT,
      citations TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      expires_at TEXT
    );
    CREATE INDEX IF NOT EXISTS wiki_operations_active
      ON wiki_operations(state) WHERE state IN ('awaiting_choice','awaiting_targets','queued','running');

    CREATE TABLE IF NOT EXISTS wiki_operation_targets (
      operation_id TEXT NOT NULL,
      wiki_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('pending','running','committed','skipped','failed','cancelled','recovery_required')),
      phase TEXT NOT NULL,
      source_id TEXT,
      receipt TEXT,
      error TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY(operation_id, wiki_id)
    );

    CREATE TABLE IF NOT EXISTS wiki_operation_drafts (
      operation_id TEXT NOT NULL,
      wiki_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      payload TEXT NOT NULL,
      base_hash TEXT,
      is_new INTEGER NOT NULL,
      PRIMARY KEY(operation_id, wiki_id, slug)
    );

    CREATE TABLE IF NOT EXISTS wiki_sources (
      id TEXT PRIMARY KEY,
      wiki_id TEXT NOT NULL,
      file TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('note','query-answer')),
      note_storage_id TEXT,
      note_id TEXT,
      note_path TEXT,
      query_operation_id TEXT,
      answer_hash TEXT,
      content_hash TEXT NOT NULL,
      images TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS wiki_sources_dedup
      ON wiki_sources(wiki_id, note_storage_id, note_id, content_hash);

    CREATE TABLE IF NOT EXISTS wiki_source_reads (
      operation_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      read_until INTEGER NOT NULL,
      PRIMARY KEY(operation_id, source_id)
    );

    CREATE TABLE IF NOT EXISTS wiki_query_reads (
      operation_id TEXT NOT NULL,
      wiki_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      hash TEXT NOT NULL,
      revision INTEGER NOT NULL,
      read_at TEXT NOT NULL,
      PRIMARY KEY(operation_id, wiki_id, slug, hash)
    );

    CREATE TABLE IF NOT EXISTS wiki_query_outbox (
      operation_id TEXT PRIMARY KEY,
      recipient_session_id TEXT NOT NULL,
      body TEXT,
      state TEXT NOT NULL CHECK(state IN ('pending','delivered','unavailable')),
      attempts INTEGER NOT NULL,
      next_attempt_at TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      delivered_at TEXT
    );

    CREATE TABLE IF NOT EXISTS wiki_write_intents (
      id TEXT PRIMARY KEY,
      operation_id TEXT NOT NULL,
      wiki_id TEXT NOT NULL,
      files TEXT NOT NULL,
      decision INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('prepared','committed','aborted')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS wiki_write_intents_pending
      ON wiki_write_intents(wiki_id) WHERE state <> 'committed';

    CREATE TABLE IF NOT EXISTS wiki_checks (
      id TEXT PRIMARY KEY,
      wiki_id TEXT NOT NULL,
      request_id TEXT NOT NULL UNIQUE,
      request_digest TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('queued','running','completed','failed','interrupted')),
      result TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE TABLE IF NOT EXISTS wiki_lint_reports (
      wiki_id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('structure','semantic')),
      operation_id TEXT NOT NULL,
      analysis_started_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      evaluated_manifest TEXT NOT NULL,
      committed_manifest TEXT,
      pre_findings TEXT NOT NULL,
      post_findings TEXT NOT NULL,
      edits TEXT NOT NULL,
      semantic_status TEXT NOT NULL CHECK(semantic_status IN ('none','complete','incomplete')),
      semantic_text TEXT
    );
  `)
  // Stage 0153 first kept structure checks as lint rows without a preset.
  db.exec("DELETE FROM wiki_operations WHERE kind='lint' AND preset_id IS NULL")
  ensureCatalogStates(db)
  const operations = db.prepare('PRAGMA table_info(wiki_operations)').all() as {
    name: string
  }[]
  for (const [column, definition] of [
    [
      'deduplication',
      "TEXT NOT NULL DEFAULT 'content' CHECK(deduplication IN ('content','note'))"
    ],
    ['preset_id', 'TEXT'],
    ['question', 'TEXT'],
    ['source_kind', "TEXT NOT NULL DEFAULT 'note'"],
    ['source_origin_id', 'TEXT'],
    ['answer_text', 'TEXT'],
    ['answer_hash', 'TEXT'],
    ['citations', 'TEXT']
  ] as const) {
    if (!operations.some(item => item.name === column)) {
      db.exec(`ALTER TABLE wiki_operations ADD COLUMN ${column} ${definition}`)
    }
  }
  const sources = db.prepare('PRAGMA table_info(wiki_sources)').all() as {
    name: string
  }[]
  for (const [column, definition] of [
    ['query_operation_id', 'TEXT'],
    ['answer_hash', 'TEXT']
  ] as const) {
    if (!sources.some(item => item.name === column)) {
      db.exec(`ALTER TABLE wiki_sources ADD COLUMN ${column} ${definition}`)
    }
  }
  if (probeArtifactSearch(db)) {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS wiki_search_fts
        USING fts5(title, body, tokenize='unicode61 remove_diacritics 0');
      CREATE VIRTUAL TABLE IF NOT EXISTS wiki_search_trigrams
        USING fts5(title, body, tokenize='trigram');
    `)
  }
}

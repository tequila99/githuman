import type { DatabaseSync } from 'node:sqlite'
import { probeArtifactSearch } from './artifact-search-migrations.ts'

// Wiki tables of stage 0150. Pages, links and search are projections of files.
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
      state TEXT NOT NULL CHECK(state IN ('provisioning','active','deleting')),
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
  `)
  if (probeArtifactSearch(db)) {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS wiki_search_fts
        USING fts5(title, body, tokenize='unicode61 remove_diacritics 0');
      CREATE VIRTUAL TABLE IF NOT EXISTS wiki_search_trigrams
        USING fts5(title, body, tokenize='trigram');
    `)
  }
}

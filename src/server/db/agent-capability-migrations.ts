import type { DatabaseSync } from 'node:sqlite'

/** The models and levels that each agent listed last (ADR 0136). One row per preset. */
export function applyAgentCapabilityMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_capabilities (
      preset_id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
}

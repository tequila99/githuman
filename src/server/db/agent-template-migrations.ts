import type { DatabaseSync } from 'node:sqlite'

/**
 * Launch templates of this repository (ADR 0136). The database file belongs to
 * one repository, so the table needs no repository column.
 */
export function applyAgentTemplateMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_launch_templates (
      id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      preset_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      level TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS agent_launch_template_name
      ON agent_launch_templates(name_key) WHERE deleted_at IS NULL;
  `)
  const columns = db.prepare('PRAGMA table_info(agent_launch_templates)').all()
  if (!columns.some(column => column.name === 'is_default_validator')) {
    db.exec(
      'ALTER TABLE agent_launch_templates ADD COLUMN is_default_validator INTEGER NOT NULL DEFAULT 0 CHECK (is_default_validator IN (0,1))'
    )
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS agent_launch_template_default_validator
    ON agent_launch_templates(is_default_validator)
    WHERE is_default_validator=1 AND deleted_at IS NULL`)
}

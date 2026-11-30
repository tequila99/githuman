import type { DatabaseSync } from 'node:sqlite'
import { withSavepoint } from './transaction.ts'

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
  withSavepoint(db, () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_launch_template_roles (
        role TEXT PRIMARY KEY NOT NULL,
        template_id TEXT NOT NULL REFERENCES agent_launch_templates(id)
      );
    `)
    const columns = db
      .prepare('PRAGMA table_info(agent_launch_templates)')
      .all()
    if (columns.some(column => column.name === 'is_default_validator')) {
      db.exec(`
        INSERT INTO agent_launch_template_roles(role, template_id)
          SELECT 'DEFAULT_VALIDATOR', id FROM agent_launch_templates
          WHERE is_default_validator=1 AND deleted_at IS NULL;
        DROP INDEX IF EXISTS agent_launch_template_default_validator;
        ALTER TABLE agent_launch_templates DROP COLUMN is_default_validator;
      `)
    }
  })
}

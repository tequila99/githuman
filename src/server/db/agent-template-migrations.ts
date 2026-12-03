import type { DatabaseSync } from 'node:sqlite'
import { DatabaseForeignKeyError } from '../errors/database.ts'
import { withSavepoint } from './transaction.ts'

// Keep the initial schema and the rebuilt table identical.
const TEMPLATE_FIELDS = `
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  preset_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  level TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT`
// Copy columns explicitly so legacy column order cannot change stored values.
const TEMPLATE_COLUMNS =
  'id,revision,name,name_key,preset_id,model_id,level,created_at,updated_at,deleted_at'
// Recreate the child table only after its parent has the final name.
const ROLES_SCHEMA = `CREATE TABLE IF NOT EXISTS agent_launch_template_roles (
  role TEXT PRIMARY KEY NOT NULL,
  template_id TEXT NOT NULL REFERENCES agent_launch_templates(id)
)`

/** Launch templates and their role assignments belong to one repository. */
export function applyAgentTemplateMigrations(db: DatabaseSync): void {
  withSavepoint(db, () => {
    db.exec(
      `CREATE TABLE IF NOT EXISTS agent_launch_templates (${TEMPLATE_FIELDS})`
    )
    db.exec(ROLES_SCHEMA)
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
    const rebuild = columns.some(
      column => column.name === 'level' && column.notnull === 1
    )
    if (rebuild) {
      const roles = db
        .prepare('SELECT role, template_id FROM agent_launch_template_roles')
        .all()
      // Dropping the child first preserves foreign-key enforcement throughout the migration.
      db.exec(`
        DROP TABLE agent_launch_template_roles;
        CREATE TABLE agent_launch_templates_nullable (${TEMPLATE_FIELDS});
        INSERT INTO agent_launch_templates_nullable (${TEMPLATE_COLUMNS})
          SELECT ${TEMPLATE_COLUMNS} FROM agent_launch_templates;
        DROP TABLE agent_launch_templates;
        ALTER TABLE agent_launch_templates_nullable RENAME TO agent_launch_templates;
      `)
      db.exec(ROLES_SCHEMA)
      const insert = db.prepare(
        'INSERT INTO agent_launch_template_roles(role, template_id) VALUES (?,?)'
      )
      for (const role of roles) insert.run(role.role, role.template_id)
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS agent_launch_template_name
      ON agent_launch_templates(name_key) WHERE deleted_at IS NULL`)
    // Check only references to the rebuilt table. A violation in another table must not stop each start.
    if (
      rebuild &&
      db
        .prepare('PRAGMA foreign_key_check')
        .all()
        .some(row => row.parent === 'agent_launch_templates')
    ) {
      throw new DatabaseForeignKeyError()
    }
  })
}

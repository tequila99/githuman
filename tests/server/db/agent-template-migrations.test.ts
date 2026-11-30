import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { applyAgentTemplateMigrations } from '../../../src/server/db/agent-template-migrations.ts'

test('templates without the old flag gain no roles, and SQLite rejects duplicate owners', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`CREATE TABLE agent_launch_templates (
    id TEXT PRIMARY KEY, revision INTEGER NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL,
    preset_id TEXT NOT NULL, model_id TEXT NOT NULL, level TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  ); INSERT INTO agent_launch_templates VALUES ('a',1,'A','a','fake','m','high','','',NULL),
    ('b',1,'B','b','fake','m','high','','',NULL)`)
  applyAgentTemplateMigrations(db)
  applyAgentTemplateMigrations(db)
  assert.deepEqual(
    db.prepare('SELECT role FROM agent_launch_template_roles').all(),
    []
  )
  db.exec(
    "INSERT INTO agent_launch_template_roles VALUES ('DEFAULT_VALIDATOR', 'a')"
  )
  assert.throws(() =>
    db.exec(
      "INSERT INTO agent_launch_template_roles VALUES ('DEFAULT_VALIDATOR', 'b')"
    )
  )
})

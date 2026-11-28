import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { applyAgentTemplateMigrations } from '../../../src/server/db/agent-template-migrations.ts'

test('the default flag upgrades existing templates and the index rejects two active defaults', t => {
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
  assert.equal(
    db
      .prepare(
        'SELECT is_default_validator FROM agent_launch_templates WHERE id=?'
      )
      .get('a')?.is_default_validator,
    0
  )
  db.exec(
    "UPDATE agent_launch_templates SET is_default_validator=1 WHERE id='a'"
  )
  assert.throws(() =>
    db.exec(
      "UPDATE agent_launch_templates SET is_default_validator=1 WHERE id='b'"
    )
  )
})

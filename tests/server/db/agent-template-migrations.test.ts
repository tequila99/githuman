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

function legacyDatabase(
  t: { after: (fn: () => void) => void },
  oldFlag = false
) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE agent_launch_templates (
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL,
      preset_id TEXT NOT NULL, model_id TEXT NOT NULL, level TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
      ${oldFlag ? ', is_default_validator INTEGER NOT NULL DEFAULT 0' : ''}
    );
    CREATE UNIQUE INDEX agent_launch_template_name
      ON agent_launch_templates(name_key) WHERE deleted_at IS NULL;
    INSERT INTO agent_launch_templates
      (id,revision,name,name_key,preset_id,model_id,level,created_at,updated_at,deleted_at)
      VALUES ('active',7,'Active','active','fake','m1','high','created','updated',NULL),
        ('deleted',9,'Active','active','fake','m2','low','old-created','old-updated','deleted');
  `)
  if (oldFlag) {
    db.exec(`CREATE UNIQUE INDEX agent_launch_template_default_validator
      ON agent_launch_templates(is_default_validator) WHERE is_default_validator=1 AND deleted_at IS NULL;
      UPDATE agent_launch_templates SET is_default_validator=1 WHERE id='active'`)
  } else {
    db.exec(`CREATE TABLE agent_launch_template_roles (
      role TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL REFERENCES agent_launch_templates(id));
      INSERT INTO agent_launch_template_roles VALUES ('DEFAULT_VALIDATOR','active'), ('FUTURE_ROLE','deleted')`)
  }
  return db
}

for (const oldFlag of [false, true]) {
  test(`nullable migration preserves every row, role, index and foreign key (old flag: ${oldFlag})`, t => {
    const db = legacyDatabase(t, oldFlag)
    const columns =
      'id,revision,name,name_key,preset_id,model_id,level,created_at,updated_at,deleted_at'
    const before = db
      .prepare(`SELECT ${columns} FROM agent_launch_templates ORDER BY id`)
      .all()
    applyAgentTemplateMigrations(db)
    assert.deepEqual(
      db
        .prepare(`SELECT ${columns} FROM agent_launch_templates ORDER BY id`)
        .all(),
      before
    )
    const roles = db
      .prepare('SELECT * FROM agent_launch_template_roles ORDER BY role')
      .all()
    assert.deepEqual(
      roles.map(role => [role.role, role.template_id]),
      oldFlag
        ? [['DEFAULT_VALIDATOR', 'active']]
        : [
            ['DEFAULT_VALIDATOR', 'active'],
            ['FUTURE_ROLE', 'deleted']
          ]
    )
    assert.equal(
      db
        .prepare('PRAGMA table_info(agent_launch_templates)')
        .all()
        .find(column => column.name === 'level')?.notnull,
      0
    )
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    assert.equal(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys, 1)
    assert.equal(
      db.prepare('PRAGMA foreign_key_list(agent_launch_template_roles)').get()
        ?.table,
      'agent_launch_templates'
    )
    assert.throws(
      () =>
        db.exec(
          `INSERT INTO agent_launch_template_roles VALUES ('BAD','missing')`
        ),
      /FOREIGN KEY/
    )
    assert.throws(
      () =>
        db.exec(
          `UPDATE agent_launch_templates SET deleted_at=NULL WHERE id='deleted'`
        ),
      /UNIQUE/
    )
    db.exec(`UPDATE agent_launch_templates SET level=NULL WHERE id='active'`)
    applyAgentTemplateMigrations(db)
    assert.equal(
      db
        .prepare("SELECT level FROM agent_launch_templates WHERE id='active'")
        .get()?.level,
      null
    )
    assert.deepEqual(
      db
        .prepare('SELECT * FROM agent_launch_template_roles ORDER BY role')
        .all(),
      roles
    )
  })
}

test('new databases accept null levels from the first migration', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('PRAGMA foreign_keys=ON')
  applyAgentTemplateMigrations(db)
  db.exec(
    "INSERT INTO agent_launch_templates VALUES ('new',1,'New','new','fake','m',NULL,'','',NULL)"
  )
  assert.equal(
    db.prepare('SELECT level FROM agent_launch_templates').get()?.level,
    null
  )
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
})

for (const oldFlag of [false, true]) {
  test(`a late migration failure rolls back schema, rows and roles (old flag: ${oldFlag})`, t => {
    const db = legacyDatabase(t, oldFlag)
    const schema = () =>
      db
        .prepare(
          "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all()
    const before = schema()
    const rows = db.prepare('SELECT * FROM agent_launch_templates').all()
    const exec = db.exec.bind(db)
    const mocked = t.mock.method(db, 'exec', (sql: string) => {
      if (
        sql.startsWith(
          'CREATE UNIQUE INDEX IF NOT EXISTS agent_launch_template_name'
        )
      ) {
        throw new Error('forced late failure')
      }
      exec(sql)
    })
    assert.throws(() => applyAgentTemplateMigrations(db), /forced late failure/)
    assert.deepEqual(schema(), before)
    assert.deepEqual(
      db.prepare('SELECT * FROM agent_launch_templates').all(),
      rows
    )
    mocked.mock.restore()
    applyAgentTemplateMigrations(db)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  })
}

test('a failed foreign-key check rolls back the rebuild', t => {
  const db = legacyDatabase(t)
  db.exec(`PRAGMA foreign_keys=OFF;
    CREATE TABLE orphan (template_id TEXT REFERENCES agent_launch_templates(id));
    INSERT INTO orphan VALUES ('missing'); PRAGMA foreign_keys=ON`)
  assert.throws(() => applyAgentTemplateMigrations(db), {
    code: 'GHT_DB_FOREIGN_KEY'
  })
  assert.equal(
    db
      .prepare('PRAGMA table_info(agent_launch_templates)')
      .all()
      .find(column => column.name === 'level')?.notnull,
    1
  )
  assert.equal(
    db
      .prepare('SELECT COUNT(*) AS count FROM agent_launch_template_roles')
      .get()?.count,
    2
  )
})

test('a foreign-key violation outside the templates does not block the migration', t => {
  const db = legacyDatabase(t)
  db.exec(`PRAGMA foreign_keys=OFF;
    CREATE TABLE parents (id TEXT PRIMARY KEY);
    CREATE TABLE unrelated (parent_id TEXT REFERENCES parents(id));
    INSERT INTO unrelated VALUES ('missing'); PRAGMA foreign_keys=ON`)
  applyAgentTemplateMigrations(db)
  applyAgentTemplateMigrations(db)
  assert.equal(
    db
      .prepare('PRAGMA table_info(agent_launch_templates)')
      .all()
      .find(column => column.name === 'level')?.notnull,
    0
  )
})

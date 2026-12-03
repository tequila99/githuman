import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyAgentTemplateMigrations } from '../../../src/server/db/agent-template-migrations.ts'
import { createTestDatabase } from '../../../src/server/db/index.ts'
import { AgentTemplateInputError } from '../../../src/server/errors/agents.ts'
import { AgentTemplateService } from '../../../src/server/services/agent-template.service.ts'
import { MAX_AGENT_TEMPLATES } from '../../../src/shared/agent-templates/constants.ts'
import type { AgentPresetInfo } from '../../../src/shared/agents/types.ts'

const PRESETS: AgentPresetInfo[] = [
  {
    id: 'claude',
    title: 'Claude Code',
    available: true,
    autoApprovesEdits: false
  },
  { id: 'pi', title: 'pi', available: true, autoApprovesEdits: false },
  { id: 'cursor', title: 'Cursor', available: false, autoApprovesEdits: false }
]

function setup(presets: () => AgentPresetInfo[] = () => PRESETS) {
  const db = createTestDatabase()
  return { db, service: new AgentTemplateService(db, presets) }
}

const input = (name: string, extra: Record<string, string> = {}) => ({
  name,
  presetId: 'claude',
  modelId: 'sonnet',
  level: 'high',
  ...extra
})

test('a template is created, listed and read with its stored fields', () => {
  const { service } = setup()
  const created = service.create(input('  Review  '))
  assert.equal(created.name, 'Review')
  assert.equal(created.revision, 1)
  assert.deepEqual(service.list(), [created])
  assert.deepEqual(service.get(created.id), created)
})

test('the same parameters under two names are allowed', () => {
  const { service } = setup()
  service.create(input('One'))
  service.create(input('Two'))
  assert.equal(service.list().length, 2)
})

test('a name that differs only in case or Unicode form is taken', () => {
  const { service } = setup()
  service.create(input('Проверка'))
  for (const name of ['проверка', 'ПРОВЕРКА ']) {
    assert.throws(() => service.create(input(name)), {
      code: 'GHT_AGENT_TEMPLATE_NAME_TAKEN'
    })
  }
  service.create(input('Café'))
  assert.throws(() => service.create(input('café')), {
    code: 'GHT_AGENT_TEMPLATE_NAME_TAKEN'
  })
})

test('a rename to a taken name fails and keeps the old name and revision', () => {
  const { service } = setup()
  service.create(input('One'))
  const two = service.create(input('Two'))
  assert.throws(() => service.update(two.id, 1, input('one')), {
    code: 'GHT_AGENT_TEMPLATE_NAME_TAKEN'
  })
  assert.deepEqual(service.get(two.id), two)
  // The own name in another case is not a conflict.
  assert.equal(service.update(two.id, 1, input('TWO')).name, 'TWO')
})

test('an update raises the revision and a stale revision is refused', () => {
  const { service } = setup()
  const created = service.create(input('One'))
  const next = service.update(created.id, 1, input('One', { level: 'low' }))
  assert.equal(next.revision, 2)
  assert.equal(next.level, 'low')
  assert.throws(() => service.update(created.id, 1, input('One')), {
    code: 'GHT_AGENT_TEMPLATE_REVISION'
  })
  assert.throws(() => service.remove(created.id, 1), {
    code: 'GHT_AGENT_TEMPLATE_REVISION'
  })
})

test('a soft delete frees the name and the place', () => {
  const { service } = setup()
  const created = service.create(input('One'))
  service.remove(created.id, 1)
  assert.deepEqual(service.list(), [])
  assert.throws(() => service.get(created.id), {
    code: 'GHT_AGENT_TEMPLATE_NOT_FOUND'
  })
  assert.throws(() => service.update(created.id, 2, input('Other')), {
    code: 'GHT_AGENT_TEMPLATE_NOT_FOUND'
  })
  assert.equal(service.create(input('One')).revision, 1)
})

test('the limit counts active templates only', () => {
  const { service } = setup()
  const first = service.create(input('T0'))
  for (let index = 1; index < MAX_AGENT_TEMPLATES; index += 1) {
    service.create(input(`T${index}`))
  }
  assert.throws(() => service.create(input('Extra')), {
    code: 'GHT_AGENT_TEMPLATE_LIMIT'
  })
  service.remove(first.id, 1)
  service.create(input('Extra'))
})

test('input outside the limits or with an unknown agent is refused', () => {
  const { service } = setup()
  const refused = (value: ReturnType<typeof input>) =>
    assert.throws(() => service.create(value), {
      code: 'GHT_AGENT_TEMPLATE_INVALID'
    })
  refused(input('   '))
  refused(input('x'.repeat(81)))
  refused(input('One', { modelId: ' ' }))
  refused(input('One', { modelId: 'm'.repeat(201) }))
  refused(input('One', { level: '' }))
  refused(input('One', { presetId: 'nope' }))
  service.create(input('x'.repeat(80)))
  // 80 emoji are 160 UTF-16 units but 80 characters.
  service.create(input('\u{1F600}'.repeat(80)))
  refused(input('\u{1F600}'.repeat(81)))
})

test('resolve fixes the stored parameters for an available agent', () => {
  const { service } = setup()
  const created = service.create(input('One'))
  assert.deepEqual(service.resolve(created.id, 1), {
    templateId: created.id,
    templateRevision: 1,
    presetId: 'claude',
    modelId: 'sonnet',
    level: 'high'
  })
})

test('resolve refuses a deleted, changed, missing-agent or unavailable-agent template', () => {
  let presets = PRESETS
  const { service } = setup(() => presets)
  const created = service.create(input('One'))
  service.update(created.id, 1, input('One'))
  assert.throws(() => service.resolve(created.id, 1), {
    code: 'GHT_AGENT_TEMPLATE_REVISION'
  })

  presets = PRESETS.filter(item => item.id !== 'claude')
  assert.throws(() => service.resolve(created.id, 2), {
    code: 'GHT_AGENT_TEMPLATE_PRESET_UNAVAILABLE',
    message: /not in the configuration/
  })

  const cursor = service.create(input('Cursor', { presetId: 'cursor' }))
  presets = PRESETS
  assert.throws(() => service.resolve(cursor.id, 1), {
    code: 'GHT_AGENT_TEMPLATE_PRESET_UNAVAILABLE',
    message: /not available on this machine/
  })

  service.remove(created.id, 2)
  assert.throws(() => service.resolve(created.id, 3), {
    code: 'GHT_AGENT_TEMPLATE_NOT_FOUND'
  })
})

test('the editing path keeps working while the agent is unavailable', () => {
  const { service } = setup()
  const cursor = service.create(input('Cursor', { presetId: 'cursor' }))
  const moved = service.update(cursor.id, 1, input('Cursor'))
  assert.equal(moved.presetId, 'claude')
})

test('one default validator is stored per repository and switching it invalidates the old revision', () => {
  const { db, service } = setup()
  const first = service.create({ ...input('One'), isDefaultValidator: true })
  const second = service.create(input('Two'))
  assert.equal(first.isDefaultValidator, true)
  assert.equal(second.isDefaultValidator, false)
  service.update(second.id, 1, { ...input('Two'), isDefaultValidator: true })
  assert.equal(service.get(first.id).isDefaultValidator, false)
  assert.equal(service.get(first.id).revision, 2)
  assert.equal(service.list().filter(item => item.isDefaultValidator).length, 1)
  assert.throws(() => service.update(first.id, 1, input('One')), {
    code: 'GHT_AGENT_TEMPLATE_REVISION'
  })
  const reopened = new AgentTemplateService(db, () => PRESETS)
  assert.equal(reopened.get(second.id).isDefaultValidator, true)
  const preserved = reopened.update(second.id, 2, input('Two'))
  assert.equal(preserved.isDefaultValidator, true)
  const cleared = reopened.update(second.id, preserved.revision, {
    ...input('Two'),
    isDefaultValidator: false
  })
  assert.equal(cleared.isDefaultValidator, false)
  assert.equal(
    service.list().some(item => item.isDefaultValidator),
    false
  )
})

test('a failed default change rolls back the previous default and its revision', () => {
  const { service } = setup()
  const first = service.create({ ...input('One'), isDefaultValidator: true })
  const second = service.create(input('Two'))
  assert.throws(
    () => service.create({ ...input('One'), isDefaultValidator: true }),
    { code: 'GHT_AGENT_TEMPLATE_NAME_TAKEN' }
  )
  assert.deepEqual(service.get(first.id), first)
  assert.throws(
    () =>
      service.update(second.id, 1, {
        ...input('One'),
        isDefaultValidator: true
      }),
    { code: 'GHT_AGENT_TEMPLATE_NAME_TAKEN' }
  )
  assert.deepEqual(service.get(first.id), first)
  assert.throws(
    () =>
      service.update(second.id, 5, {
        ...input('Two'),
        isDefaultValidator: true
      }),
    { code: 'GHT_AGENT_TEMPLATE_REVISION' }
  )
  assert.deepEqual(service.get(first.id), first)
})

test('deleting the default clears it and does not affect another repository', () => {
  const { db, service } = setup()
  const first = service.create({ ...input('One'), isDefaultValidator: true })
  const other = setup().service
  const otherDefault = other.create({
    ...input('Other'),
    isDefaultValidator: true
  })
  service.remove(first.id, first.revision)
  assert.equal(
    service.list().some(item => item.isDefaultValidator),
    false
  )
  assert.equal(
    db
      .prepare(
        'SELECT COUNT(*) AS count FROM agent_launch_template_roles WHERE template_id=?'
      )
      .get(first.id)?.count,
    0
  )
  assert.equal(other.get(otherDefault.id).isDefaultValidator, true)
})

test('deleting a default validator transfers the flag and rolls back on a stale replacement', () => {
  const { service } = setup()
  const previous = service.create({
    ...input('Previous'),
    isDefaultValidator: true
  })
  const replacement = service.create(input('Replacement'))

  assert.throws(
    () =>
      service.remove(
        previous.id,
        previous.revision,
        replacement.id,
        replacement.revision + 1
      ),
    { code: 'GHT_AGENT_TEMPLATE_REVISION' }
  )
  assert.deepEqual(service.get(previous.id), previous)
  assert.deepEqual(service.get(replacement.id), replacement)

  service.remove(
    previous.id,
    previous.revision,
    replacement.id,
    replacement.revision
  )
  const remaining = service.list()
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0]?.id, replacement.id)
  assert.equal(remaining[0]?.revision, replacement.revision + 1)
  assert.equal(remaining[0]?.isDefaultValidator, true)
})

test('a bad replacement is refused and nothing is deleted', () => {
  const { service } = setup()
  const previous = service.create({
    ...input('Previous'),
    isDefaultValidator: true
  })
  const other = service.create(input('Other'))
  const gone = service.create(input('Gone'))
  service.remove(gone.id, gone.revision)
  const refused = (...args: [string, number, string?, number?]) =>
    assert.throws(() => service.remove(...args), {
      code: 'GHT_AGENT_TEMPLATE_INVALID'
    })

  refused(previous.id, previous.revision, other.id)
  refused(previous.id, previous.revision, previous.id, previous.revision)
  refused(other.id, other.revision, previous.id, previous.revision)
  assert.throws(
    () =>
      service.remove(previous.id, previous.revision, gone.id, gone.revision),
    { code: 'GHT_AGENT_TEMPLATE_NOT_FOUND' }
  )
  assert.deepEqual(service.get(previous.id), previous)
  assert.deepEqual(service.get(other.id), other)
})

test('the legacy default migrates once, and clearing it survives migration replay', () => {
  const { db, service } = setup()
  const template = service.create(input('Legacy'))
  db.exec(`
    DROP TABLE agent_launch_template_roles;
    ALTER TABLE agent_launch_templates ADD COLUMN is_default_validator INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX agent_launch_template_default_validator
      ON agent_launch_templates(is_default_validator)
      WHERE is_default_validator=1 AND deleted_at IS NULL;
    UPDATE agent_launch_templates SET is_default_validator=1;
  `)
  applyAgentTemplateMigrations(db)
  assert.deepEqual(service.get(template.id).roles, ['DEFAULT_VALIDATOR'])
  const cleared = service.update(template.id, template.revision, {
    ...input('Legacy'),
    roles: []
  })
  applyAgentTemplateMigrations(db)
  assert.deepEqual(service.get(template.id), cleared)
  assert.deepEqual(cleared.roles, [])
})

test('contradicting roles and isDefaultValidator are rejected', () => {
  const { service } = setup()
  assert.throws(
    () =>
      service.create({
        ...input('Conflict'),
        roles: [],
        isDefaultValidator: true
      }),
    AgentTemplateInputError
  )
})

test('null levels survive create, update, resolve, roles and revisions', () => {
  const { db, service } = setup()
  const created = service.create({
    ...input('No level'),
    level: null,
    roles: ['DEFAULT_VALIDATOR']
  })
  assert.equal(created.level, null)
  assert.deepEqual(service.get(created.id), created)
  assert.deepEqual(service.list(), [created])
  assert.equal(service.resolve(created.id, created.revision).level, null)
  assert.equal(created.isDefaultValidator, true)
  const stringLevel = service.update(created.id, 1, input('No level'))
  assert.equal(stringLevel.level, 'high')
  const back = service.update(created.id, 2, {
    ...input('No level'),
    level: null
  })
  assert.equal(back.level, null)
  assert.equal(back.revision, 3)
  assert.equal(back.isDefaultValidator, true)
  assert.throws(() => service.update(created.id, 2, input('No level')), {
    code: 'GHT_AGENT_TEMPLATE_REVISION'
  })
  assert.equal(
    new AgentTemplateService(db, () => PRESETS).get(created.id).level,
    null
  )
  for (const level of ['', '   ']) {
    assert.throws(() => service.create({ ...input('Bad'), level }), {
      code: 'GHT_AGENT_TEMPLATE_INVALID'
    })
  }
})

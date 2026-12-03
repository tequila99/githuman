import type { DatabaseSync } from 'node:sqlite'
import {
  DEFAULT_VALIDATOR_ROLE,
  type AgentTemplateRole
} from '../../shared/agent-templates/constants.ts'
import type { AgentTemplate } from '../../shared/agent-templates/types.ts'

interface TemplateRow {
  id: string
  revision: number
  name: string
  preset_id: string
  model_id: string
  level: string | null
  created_at: string
  roles: string
  updated_at: string
}

/** Values that a create or an update stores. */
export interface AgentTemplateValues {
  name: string
  nameKey: string
  presetId: string
  modelId: string
  level: string | null
  roles: AgentTemplateRole[]
}

// Read template metadata and role ownership from the same SQLite snapshot.
const COLUMNS = `id,revision,name,preset_id,model_id,level,created_at,updated_at,
  (SELECT json_group_array(role) FROM agent_launch_template_roles
   WHERE template_id=agent_launch_templates.id) AS roles`

function toTemplate(row: TemplateRow): AgentTemplate {
  const roles = JSON.parse(row.roles) as AgentTemplateRole[]
  return {
    id: row.id,
    revision: row.revision,
    name: row.name,
    presetId: row.preset_id,
    modelId: row.model_id,
    level: row.level,
    roles,
    isDefaultValidator: roles.includes(DEFAULT_VALIDATOR_ROLE),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class AgentTemplateRepository {
  readonly #db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.#db = db
  }

  /** Active templates, oldest first. */
  list(): AgentTemplate[] {
    return (
      this.#db
        .prepare(
          `SELECT ${COLUMNS} FROM agent_launch_templates WHERE deleted_at IS NULL ORDER BY created_at, id`
        )
        .all() as unknown as TemplateRow[]
    ).map(toTemplate)
  }

  /** The active template, or undefined when it is deleted or unknown. */
  get(id: string): AgentTemplate | undefined {
    const row = this.#db
      .prepare(
        `SELECT ${COLUMNS} FROM agent_launch_templates WHERE id=? AND deleted_at IS NULL`
      )
      .get(id) as unknown as TemplateRow | undefined
    return row ? toTemplate(row) : undefined
  }

  countActive(): number {
    const row = this.#db
      .prepare(
        'SELECT COUNT(*) AS count FROM agent_launch_templates WHERE deleted_at IS NULL'
      )
      .get() as { count: number }
    return row.count
  }

  /** Throws a constraint error when an active template has the same name key. */
  insert(id: string, values: AgentTemplateValues, now: string): void {
    this.#db
      .prepare(
        `INSERT INTO agent_launch_templates
         (id,revision,name,name_key,preset_id,model_id,level,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        1,
        values.name,
        values.nameKey,
        values.presetId,
        values.modelId,
        values.level,
        now,
        now
      )
  }

  /** Returns false when the revision no longer matches or the template is deleted. */
  update(
    id: string,
    expectedRevision: number,
    values: AgentTemplateValues,
    now: string
  ): boolean {
    const result = this.#db
      .prepare(
        `UPDATE agent_launch_templates
         SET revision=revision+1,name=?,name_key=?,preset_id=?,model_id=?,level=?,updated_at=?
         WHERE id=? AND revision=? AND deleted_at IS NULL`
      )
      .run(
        values.name,
        values.nameKey,
        values.presetId,
        values.modelId,
        values.level,
        now,
        id,
        expectedRevision
      )
    return result.changes === 1
  }

  /** Replaces ownership and invalidates forms of templates that lost roles. */
  replaceRoles(id: string, roles: AgentTemplateRole[], now: string): void {
    const roleList = JSON.stringify(roles)
    this.#db
      .prepare(`
      UPDATE agent_launch_templates SET revision=revision+1,updated_at=?
      WHERE id IN (
        SELECT template_id FROM agent_launch_template_roles
        WHERE template_id<>? AND role IN (SELECT value FROM json_each(?))
      )
    `)
      .run(now, id, roleList)
    this.#db
      .prepare('DELETE FROM agent_launch_template_roles WHERE template_id=?')
      .run(id)
    this.#db
      .prepare(`
      INSERT INTO agent_launch_template_roles(role, template_id)
      SELECT value, ? FROM json_each(?) WHERE true
      ON CONFLICT(role) DO UPDATE SET template_id=excluded.template_id
    `)
      .run(id, roleList)
  }

  /** Updates the revision when only role ownership changes. */
  touch(id: string, expectedRevision: number, now: string): boolean {
    return (
      this.#db
        .prepare(`
      UPDATE agent_launch_templates SET revision=revision+1,updated_at=?
      WHERE id=? AND revision=? AND deleted_at IS NULL
    `)
        .run(now, id, expectedRevision).changes === 1
    )
  }

  /** Marks the template deleted. Returns false when the revision no longer matches. */
  softDelete(id: string, expectedRevision: number, now: string): boolean {
    const result = this.#db
      .prepare(
        `UPDATE agent_launch_templates
         SET revision=revision+1,deleted_at=?,updated_at=?
         WHERE id=? AND revision=? AND deleted_at IS NULL`
      )
      .run(now, now, id, expectedRevision)
    return result.changes === 1
  }
}

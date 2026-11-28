import type { DatabaseSync } from 'node:sqlite'
import type { AgentTemplate } from '../../shared/agent-templates/types.ts'

interface TemplateRow {
  id: string
  revision: number
  name: string
  preset_id: string
  model_id: string
  level: string
  created_at: string
  is_default_validator: number
  updated_at: string
}

/** Values that a create or an update stores. */
export interface AgentTemplateValues {
  name: string
  nameKey: string
  presetId: string
  modelId: string
  level: string
  isDefaultValidator: boolean
}

const COLUMNS =
  'id,revision,name,preset_id,model_id,level,is_default_validator,created_at,updated_at'

function toTemplate(row: TemplateRow): AgentTemplate {
  return {
    id: row.id,
    revision: row.revision,
    name: row.name,
    presetId: row.preset_id,
    modelId: row.model_id,
    level: row.level,
    isDefaultValidator: row.is_default_validator === 1,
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
         (id,revision,name,name_key,preset_id,model_id,level,is_default_validator,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        id,
        1,
        values.name,
        values.nameKey,
        values.presetId,
        values.modelId,
        values.level,
        Number(values.isDefaultValidator),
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
         SET revision=revision+1,name=?,name_key=?,preset_id=?,model_id=?,level=?,is_default_validator=?,updated_at=?
         WHERE id=? AND revision=? AND deleted_at IS NULL`
      )
      .run(
        values.name,
        values.nameKey,
        values.presetId,
        values.modelId,
        values.level,
        Number(values.isDefaultValidator),
        now,
        id,
        expectedRevision
      )
    return result.changes === 1
  }

  /** Changing the default also invalidates forms that still show the previous flag. */
  clearDefaultValidator(exceptId: string, now: string): void {
    this.#db
      .prepare(`UPDATE agent_launch_templates
      SET is_default_validator=0,revision=revision+1,updated_at=?
      WHERE id<>? AND deleted_at IS NULL AND is_default_validator=1`)
      .run(now, exceptId)
  }

  /** Marks the template deleted. Returns false when the revision no longer matches. */
  softDelete(id: string, expectedRevision: number, now: string): boolean {
    const result = this.#db
      .prepare(
        `UPDATE agent_launch_templates
         SET revision=revision+1,is_default_validator=0,deleted_at=?,updated_at=?
         WHERE id=? AND revision=? AND deleted_at IS NULL`
      )
      .run(now, now, id, expectedRevision)
    return result.changes === 1
  }
}

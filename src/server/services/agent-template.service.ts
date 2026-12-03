import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  AGENT_TEMPLATE_LEVEL_MAX,
  AGENT_TEMPLATE_MODEL_MAX,
  AGENT_TEMPLATE_NAME_MAX,
  DEFAULT_VALIDATOR_ROLE,
  MAX_AGENT_TEMPLATES
} from '../../shared/agent-templates/constants.ts'
import {
  normalizeTemplateName,
  templateNameKey
} from '../../shared/agent-templates/name.ts'
import type {
  AgentLaunch,
  AgentTemplate,
  CreateAgentTemplateRequest
} from '../../shared/agent-templates/types.ts'
import type { AgentPresetInfo } from '../../shared/agents/types.ts'
import { withSavepoint } from '../db/transaction.ts'
import { isSqliteUniqueError } from '../db/sqlite-error.ts'
import {
  AgentTemplateInputError,
  AgentTemplateLimitError,
  AgentTemplateNameTakenError,
  AgentTemplateNotFoundError,
  AgentTemplatePresetError,
  AgentTemplateRevisionError
} from '../errors/agents.ts'
import {
  AgentTemplateRepository,
  type AgentTemplateValues
} from '../repositories/agent-template.repo.ts'

// Shown when the user acts on a template that is deleted or changed meanwhile.
const GONE_MESSAGE = 'The template was deleted or does not exist.'
const REVISION_MESSAGE =
  'The template changed after you opened it. Refresh the list and check it.'

export class AgentTemplateService {
  readonly #repository: AgentTemplateRepository
  readonly #db: DatabaseSync
  readonly #presets: () => AgentPresetInfo[]
  readonly #now: () => Date

  constructor(
    db: DatabaseSync,
    presets: () => AgentPresetInfo[],
    now: () => Date = () => new Date()
  ) {
    this.#db = db
    this.#repository = new AgentTemplateRepository(db)
    this.#presets = presets
    this.#now = now
  }

  list(): AgentTemplate[] {
    return this.#repository.list()
  }

  get(id: string): AgentTemplate {
    const template = this.#repository.get(id)
    if (!template) {
      throw new AgentTemplateNotFoundError(GONE_MESSAGE)
    }
    return template
  }

  create(input: CreateAgentTemplateRequest): AgentTemplate {
    const values = this.#values(input)
    const id = randomUUID()
    withSavepoint(this.#db, () => {
      if (this.#repository.countActive() >= MAX_AGENT_TEMPLATES) {
        throw new AgentTemplateLimitError(
          `At most ${MAX_AGENT_TEMPLATES} templates can exist in one repository. Delete one first.`
        )
      }
      this.#insert(id, values)
      this.#repository.replaceRoles(id, values.roles, this.#now().toISOString())
    })
    return this.get(id)
  }

  update(
    id: string,
    expectedRevision: number,
    input: CreateAgentTemplateRequest
  ): AgentTemplate {
    const values = this.#values(input)
    withSavepoint(this.#db, () => {
      this.#assertRevision(id, expectedRevision)
      const previous = this.get(id).roles
      if (input.roles === undefined) {
        values.roles =
          input.isDefaultValidator === undefined
            ? previous
            : [
                ...previous.filter(role => role !== DEFAULT_VALIDATOR_ROLE),
                ...values.roles
              ]
      }
      try {
        const changed = this.#repository.update(
          id,
          expectedRevision,
          values,
          this.#now().toISOString()
        )
        if (!changed) {
          throw new AgentTemplateRevisionError(REVISION_MESSAGE)
        }
        this.#repository.replaceRoles(
          id,
          values.roles,
          this.#now().toISOString()
        )
      } catch (error) {
        this.#rethrow(error)
      }
    })
    return this.get(id)
  }

  remove(
    id: string,
    expectedRevision: number,
    replacementId?: string,
    replacementRevision?: number
  ): void {
    withSavepoint(this.#db, () => {
      this.#assertRevision(id, expectedRevision)
      if (
        (replacementId === undefined) !==
        (replacementRevision === undefined)
      ) {
        throw new AgentTemplateInputError(
          'A replacement needs both its ID and its revision.'
        )
      }
      if (replacementId === id) {
        throw new AgentTemplateInputError(
          'A template cannot replace itself as the default validator.'
        )
      }
      if (replacementId !== undefined && !this.get(id).isDefaultValidator) {
        throw new AgentTemplateInputError(
          'Only the default validator needs a replacement.'
        )
      }
      const now = this.#now().toISOString()
      const changed = this.#repository.softDelete(id, expectedRevision, now)
      if (!changed) {
        throw new AgentTemplateRevisionError(REVISION_MESSAGE)
      }
      this.#repository.replaceRoles(id, [], now)
      if (replacementId !== undefined && replacementRevision !== undefined) {
        this.#assertRevision(replacementId, replacementRevision)
        if (!this.#repository.touch(replacementId, replacementRevision, now)) {
          throw new AgentTemplateRevisionError(REVISION_MESSAGE)
        }
        this.#repository.replaceRoles(
          replacementId,
          [
            ...new Set([
              ...this.get(replacementId).roles,
              DEFAULT_VALIDATOR_ROLE
            ])
          ],
          now
        )
      }
    })
  }

  /**
   * Turns the choice of the user into the launch that the server fixes.
   * Nothing is replaced by a default: any mismatch stops the start.
   */
  resolve(templateId: string, templateRevision: number): AgentLaunch {
    this.#assertRevision(templateId, templateRevision)
    const template = this.get(templateId)
    const preset = this.#presets().find(item => item.id === template.presetId)
    if (!preset) {
      throw new AgentTemplatePresetError(
        `The agent "${template.presetId}" of this template is not in the configuration. Edit the template or choose another one.`
      )
    }
    if (!preset.available) {
      throw new AgentTemplatePresetError(
        `The agent "${preset.title}" of this template is not available on this machine.`
      )
    }
    return {
      templateId,
      templateRevision,
      presetId: template.presetId,
      modelId: template.modelId,
      level: template.level
    }
  }

  #insert(id: string, values: AgentTemplateValues): void {
    try {
      this.#repository.insert(id, values, this.#now().toISOString())
    } catch (error) {
      this.#rethrow(error)
    }
  }

  #assertRevision(id: string, expectedRevision: number): void {
    const current = this.#repository.get(id)
    if (!current) {
      throw new AgentTemplateNotFoundError(GONE_MESSAGE)
    }
    if (current.revision !== expectedRevision) {
      throw new AgentTemplateRevisionError(REVISION_MESSAGE)
    }
  }

  /** Only the unique index of active names is mapped; other errors pass through. */
  #rethrow(error: unknown): never {
    if (isSqliteUniqueError(error)) {
      throw new AgentTemplateNameTakenError(
        'A template with this name already exists. Names that differ only in case are the same name.'
      )
    }
    throw error
  }

  #values(input: CreateAgentTemplateRequest): AgentTemplateValues {
    const name = normalizeTemplateName(input.name)
    const modelId = input.modelId.trim()
    const level = input.level === null ? null : input.level.trim()
    // Count characters, not UTF-16 units: an emoji is one character.
    const nameLength = Array.from(name).length
    if (nameLength === 0 || nameLength > AGENT_TEMPLATE_NAME_MAX) {
      throw new AgentTemplateInputError(
        `The name must have 1 to ${AGENT_TEMPLATE_NAME_MAX} characters.`
      )
    }
    if (modelId.length === 0 || modelId.length > AGENT_TEMPLATE_MODEL_MAX) {
      throw new AgentTemplateInputError(
        `The model must have 1 to ${AGENT_TEMPLATE_MODEL_MAX} characters.`
      )
    }
    if (
      level !== null &&
      (level.length === 0 || level.length > AGENT_TEMPLATE_LEVEL_MAX)
    ) {
      throw new AgentTemplateInputError(
        `The level must have 1 to ${AGENT_TEMPLATE_LEVEL_MAX} characters.`
      )
    }
    if (!this.#presets().some(item => item.id === input.presetId)) {
      throw new AgentTemplateInputError(
        `Unknown agent "${input.presetId}". Choose one from the list.`
      )
    }
    if (
      input.roles !== undefined &&
      input.isDefaultValidator !== undefined &&
      input.roles.includes(DEFAULT_VALIDATOR_ROLE) !== input.isDefaultValidator
    ) {
      throw new AgentTemplateInputError(
        'The roles and isDefaultValidator values contradict each other. Send only roles.'
      )
    }
    return {
      name,
      nameKey: templateNameKey(name),
      presetId: input.presetId,
      modelId,
      level,
      roles:
        input.roles ??
        (input.isDefaultValidator ? [DEFAULT_VALIDATOR_ROLE] : [])
    }
  }
}

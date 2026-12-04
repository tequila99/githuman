/** Longest template name, counted after trim and NFC normalization. */
export const AGENT_TEMPLATE_NAME_MAX = 80

/** Longest model identifier; the agent defines the format (for example `provider/id`). */
export const AGENT_TEMPLATE_MODEL_MAX = 200

/** Longest reasoning level value; the agent defines the allowed values. */
export const AGENT_TEMPLATE_LEVEL_MAX = 64

/** Active templates per repository. A soft delete frees one place. */
export const MAX_AGENT_TEMPLATES = 50

/** ACP category of the setting that holds the model. */
export const AGENT_MODEL_CATEGORY = 'model'

/** ACP category of the setting that holds the reasoning level. */
export const AGENT_LEVEL_CATEGORY = 'thought_level'

/** Levels the form suggests when the agent lists none. */
export const DEFAULT_AGENT_LEVELS = ['low', 'medium', 'high'] as const

/** Service roles that a launch template can own. */
export const AGENT_TEMPLATE_ROLES = [
  'DEFAULT_VALIDATOR',
  'DEFAULT_LIBRARIAN'
] as const

export type AgentTemplateRole = (typeof AGENT_TEMPLATE_ROLES)[number]

/** The role that artifact validation selects first. */
export const DEFAULT_VALIDATOR_ROLE: AgentTemplateRole = 'DEFAULT_VALIDATOR'

/** The role that wiki ingest selects first. */
export const DEFAULT_LIBRARIAN_ROLE: AgentTemplateRole = 'DEFAULT_LIBRARIAN'

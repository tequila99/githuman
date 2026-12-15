import createError from '@fastify/error'

export const AgentSessionError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_SESSION', '%s', 502)
export type AgentSessionError = InstanceType<typeof AgentSessionError>

export const AgentSessionStateError = createError<
  [message?: string, options?: ErrorOptions]
>(
  'GHT_AGENT_STATE',
  '%s',
  409,
  // Node's ErrorConstructor requires static fields; createError only reads Base.prototype.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- @fastify/error's Base type is stricter than its runtime contract
  AgentSessionError as unknown as ErrorConstructor
)
export type AgentSessionStateError = InstanceType<typeof AgentSessionStateError>

// A separate code lets the client tell a stale form from a busy chat.
export const AgentUiStaleError = createError<
  [message?: string, options?: ErrorOptions]
>(
  'GHT_AGENT_UI_STALE',
  '%s',
  409,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same Base.prototype contract as AgentSessionStateError
  AgentSessionError as unknown as ErrorConstructor
)
export type AgentUiStaleError = InstanceType<typeof AgentUiStaleError>

export const AgentConfigError = createError<
  [message?: string, options?: ErrorOptions]
>(
  'GHT_AGENT_CONFIG',
  '%s',
  400,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same Base.prototype contract as AgentSessionStateError
  AgentSessionError as unknown as ErrorConstructor
)
export type AgentConfigError = InstanceType<typeof AgentConfigError>

export const AgentContextError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_CONTEXT', '%s', 400)
export type AgentContextError = InstanceType<typeof AgentContextError>

export const UnknownAgentPresetError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_PRESET_NOT_FOUND', '%s', 404)
export type UnknownAgentPresetError = InstanceType<
  typeof UnknownAgentPresetError
>

export const TooManyAgentSessionsError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_SESSION_LIMIT', '%s', 409)
export type TooManyAgentSessionsError = InstanceType<
  typeof TooManyAgentSessionsError
>

export const AgentTemplateInputError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_INVALID', '%s', 400)
export type AgentTemplateInputError = InstanceType<
  typeof AgentTemplateInputError
>

export const AgentTemplateNotFoundError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_NOT_FOUND', '%s', 404)
export type AgentTemplateNotFoundError = InstanceType<
  typeof AgentTemplateNotFoundError
>

export const AgentTemplateNameTakenError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_NAME_TAKEN', '%s', 409)
export type AgentTemplateNameTakenError = InstanceType<
  typeof AgentTemplateNameTakenError
>

export const AgentTemplateRevisionError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_REVISION', '%s', 409)
export type AgentTemplateRevisionError = InstanceType<
  typeof AgentTemplateRevisionError
>

export const AgentTemplateLimitError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_LIMIT', '%s', 409)
export type AgentTemplateLimitError = InstanceType<
  typeof AgentTemplateLimitError
>

/** The preset of a template is gone from the config or cannot start here. */
export const AgentTemplatePresetError = createError<
  [message?: string, options?: ErrorOptions]
>('GHT_AGENT_TEMPLATE_PRESET_UNAVAILABLE', '%s', 409)
export type AgentTemplatePresetError = InstanceType<
  typeof AgentTemplatePresetError
>

/** Why the server could not apply the settings of a template to a new session. */
export type AgentLaunchFailure =
  | 'capability_missing'
  | 'model_missing'
  | 'level_missing'
  | 'level_required'
  | 'mismatch'
  | 'check_failed'

/** The agent refused or did not confirm the model or level of a template. */
export const AgentLaunchError = createError<
  [message?: string, options?: ErrorOptions]
>(
  'GHT_AGENT_LAUNCH',
  '%s',
  502,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same Base.prototype contract as AgentSessionStateError
  AgentSessionError as unknown as ErrorConstructor
)
export type AgentLaunchError = InstanceType<typeof AgentLaunchError>

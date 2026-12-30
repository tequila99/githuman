import type { Static } from '@sinclair/typebox'
import type { AgentLimitsSchema, AgentLimitWindowSchema } from './schemas.ts'

export type AgentLimitWindow = Static<typeof AgentLimitWindowSchema>

export type AgentLimits = Static<typeof AgentLimitsSchema>

import type { Static } from '@sinclair/typebox'
import type { AgentCapabilitiesSchema } from './schemas.ts'

export type AgentCapabilities = Static<typeof AgentCapabilitiesSchema>
export type AgentModelCapability = AgentCapabilities['models'][number]
export type AgentCapabilityChoice = NonNullable<
  AgentModelCapability['levels']
>[number]

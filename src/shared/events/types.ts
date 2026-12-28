import type { Static } from '@sinclair/typebox'
import type { LifecycleEventPayloadSchema } from './schemas.ts'
import {
  ARTIFACT_ACTION_STATES,
  ARTIFACT_VALIDATION_STATES
} from '../artifacts/constants.ts'
import { TRANSITION_STAGES } from '../artifact-transitions/constants.ts'

/** Event names of action requests, for example `artifact-action:authorized`. */
export const ARTIFACT_ACTION_EVENT_TYPES = lifecycleEventTypes(
  'artifact-action',
  ARTIFACT_ACTION_STATES
)
/** Event names of transition operations, one per stage. */
export const ARTIFACT_TRANSITION_EVENT_TYPES = lifecycleEventTypes(
  'artifact-transition',
  TRANSITION_STAGES
)
/** Event names of validations, one per state. */
export const ARTIFACT_VALIDATION_EVENT_TYPES = lifecycleEventTypes(
  'artifact-validation',
  ARTIFACT_VALIDATION_STATES
)

/**
 * Event names sent over the SSE stream (`GET /api/events`). A runtime list,
 * not just a type: the web client attaches one EventSource listener per
 * name, since EventSource has no catch-all for named events.
 */
export const SERVER_EVENT_TYPES = [
  'review:created',
  'review:updated',
  'review:deleted',
  'comment:created',
  'comment:updated',
  'comment:deleted',
  'notes:changed',
  'wiki:changed',
  'wiki:operation',
  'artifacts:changed',
  'task-journal:changed',
  'files:changed',
  'devices:changed',
  'repository:changed',
  'agent-limits:changed',
  ...ARTIFACT_ACTION_EVENT_TYPES,
  ...ARTIFACT_TRANSITION_EVENT_TYPES,
  ...ARTIFACT_VALIDATION_EVENT_TYPES
] as const

export type ServerEventType = (typeof SERVER_EVENT_TYPES)[number]

/** Builds `<prefix>:<state>` names so the lists of states stay the only source. */
function lifecycleEventTypes<P extends string, S extends string>(
  prefix: P,
  states: readonly S[]
): `${P}:${S}`[] {
  return states.map(state => `${prefix}:${state}` as const)
}

/** First SSE event. A changed `instanceId` on reconnect means a restart. */
export interface ServerHello {
  instanceId: string
}

/** Lifecycle event names carry the new state; the payload carries the same value. */
export type LifecycleEventType = Extract<
  ServerEventType,
  `artifact-${'action' | 'transition' | 'validation'}:${string}`
>

/** Payload of a lifecycle event: which object of which store moved to which state. */
export type LifecycleEventPayload = Static<typeof LifecycleEventPayloadSchema>

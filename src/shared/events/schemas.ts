import { Type } from '@sinclair/typebox'

export const EventStreamSchema = Type.String({
  description:
    'Server-sent events. The first event is connected with { instanceId } data. Then come review:created, review:updated, review:deleted, comment:created, comment:updated and comment:deleted with { reviewId } data, files:changed with {} data, wiki:changed with { wikiId } data (wikiId is absent when the catalog changed), wiki:operation with { operationId, state, kind } data, artifacts:changed with { storeId, storeEpoch } data, repository:changed with {} data when the server finds a Git repository, agent-limits:changed with {} data when GET /api/agent/limits has a new answer, and lifecycle events (artifact-action:<state>, artifact-transition:<stage>, artifact-validation:<state>) with { storeId, id, state } data after the server commits the change.'
})

export const LifecycleEventPayloadSchema = Type.Object(
  {
    storeId: Type.String({
      description: 'Artifact store that owns the object.'
    }),
    id: Type.String({
      description:
        'Identifier of the action request, transition operation or validation.'
    }),
    state: Type.String({
      description:
        'New state of the object. The event name ends with the same value.'
    })
  },
  { description: 'Payload of an artifact lifecycle event.' }
)

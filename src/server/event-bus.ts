import type { ServerEventType } from '../shared/events/types.ts'

export type { ServerEventType }

export interface ServerEvent {
  type: ServerEventType
  /** Present for review/comment events; omitted for repository-wide events like 'files:changed'. */
  reviewId?: string
  storeId?: string
  storeEpoch?: number
  /** Present for wiki:changed when one wiki changed. */
  wikiId?: string
  /** Present for wiki:operation: the operation and its new lifecycle state. */
  operationId?: string
  state?: string
  /** Present for lifecycle events: the object and its new state. */
  lifecycle?: { id: string; state: string }
}

export type ServerEventListener = (event: ServerEvent) => void

export interface EventBus {
  publish: (event: ServerEvent) => void
  subscribe: (listener: ServerEventListener) => () => void
}

export function createEventBus(): EventBus {
  const listeners = new Set<ServerEventListener>()

  return {
    publish(event) {
      for (const listener of listeners) {
        listener(event)
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

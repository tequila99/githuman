import type { LifecycleEventPayload } from '../../shared/events/types.ts'
import { isRecord } from '@/utils/guards'

/** Anything but a well-formed payload is ignored; the caller then rereads. */
export function parseLifecycleEvent(
  data: unknown
): LifecycleEventPayload | null {
  if (
    isRecord(data) &&
    typeof data.storeId === 'string' &&
    typeof data.id === 'string' &&
    typeof data.state === 'string'
  ) {
    return { storeId: data.storeId, id: data.id, state: data.state }
  }
  return null
}

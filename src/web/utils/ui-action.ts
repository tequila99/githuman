import type { A2uiActionPayload } from '@tequila99/a2ui-quasar'
import type { UiAction } from '../../shared/a2ui/types.ts'

export function buildUiAction(
  payload: A2uiActionPayload,
  revision: number,
  sendDataModel: boolean,
  fallback: (name: string) => string
): { text: string; context: UiAction } {
  const context: UiAction = {
    kind: 'ui-action',
    surfaceId: payload.surfaceId,
    revision,
    name: payload.name,
    sourceComponentId: payload.sourceComponentId,
    timestamp: payload.timestamp,
    context: payload.context,
    ...(payload.userMessage === undefined
      ? {}
      : { userMessage: payload.userMessage }),
    ...(payload.metadata === undefined ? {} : { metadata: payload.metadata }),
    ...(sendDataModel && 'dataModel' in payload
      ? { dataModel: payload.dataModel }
      : {})
  }
  return {
    text: payload.userMessage?.trim() || fallback(payload.name),
    context
  }
}

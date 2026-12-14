import type { Static } from '@sinclair/typebox'
import type {
  UiRenderBody,
  UiActionContextItem,
  UiRenderResultSchema
} from './schemas.ts'
export type UiRenderInput = Static<typeof UiRenderBody>
export type UiAction = Static<typeof UiActionContextItem>
export type UiRenderResult = Static<typeof UiRenderResultSchema>
export interface UiSurfaceSnapshot {
  catalogId: string
  sendDataModel: boolean
  components: Record<string, unknown>[]
  dataModel: unknown
}
export interface UiSurfaceState {
  surfaceId: string
  revision: number
  title?: string
  snapshot: UiSurfaceSnapshot
}
export interface UiEvent {
  type: 'ui'
  surfaceId: string
  revision: number
  title?: string
  deleted?: true
  snapshot?: UiSurfaceSnapshot
  messages?: unknown[]
}

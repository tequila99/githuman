import type { ActionPayload, A2uiErrorPayload } from '@a2ui/web_core/state'
export type {
  ProcessableMessage,
  ProcessableMessagePayload
} from '@a2ui/web_core/processing'
export type A2uiActionPayload = ActionPayload & { dataModel?: unknown }
export interface A2uiHostOptions {
  locale?: 'ru' | 'en'
  size?: 'sm' | 'md'
  themed?: boolean
  formatLocale?: string
  dense?: boolean
  flat?: boolean
  onAction?: (payload: A2uiActionPayload) => void | Promise<void>
  onOpenUrl?: (url: string) => void
  onError?: (error: A2uiErrorPayload) => void
  actionsEnabled?: boolean
  actionsDisabledHint?: string
  imagePolicy?: 'ask' | 'allow'
}

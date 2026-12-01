import type { Static } from '@sinclair/typebox'
import type { BusMessageSchema, BusSendSchema } from './schemas.ts'
export type BusMessage = Static<typeof BusMessageSchema>
export type BusSend = Static<typeof BusSendSchema>
export type BusPreview = Omit<BusMessage, 'body'> & {
  body: string
  uri: string
  truncated: boolean
}

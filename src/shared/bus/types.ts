import type { Static } from '@sinclair/typebox'
import type {
  BusMessageSchema,
  BusSendSchema,
  BusAskSchema,
  BusReplySchema
} from './schemas.ts'
export type BusMessage = Static<typeof BusMessageSchema>
export type BusSend = Static<typeof BusSendSchema>
export type BusPreview = Omit<BusMessage, 'body'> & {
  body: string
  uri: string
  truncated: boolean
}

export type BusStopReason = 'hop_limit' | 'ping_pong'
export interface BusChainStop {
  chainId: string
  reason: BusStopReason
}

export type BusAsk = Static<typeof BusAskSchema>
export type BusReply = Static<typeof BusReplySchema>

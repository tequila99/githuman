import type { DatabaseSync } from 'node:sqlite'
import type { BusMessage } from '../../shared/bus/types.ts'
import { withTransaction, type SyncCallback } from '../db/transaction.ts'

// Alias SQL columns so complete envelopes have one shared representation.
const COLUMNS = `id,seq,sender_session_id AS senderSessionId,recipient_session_id AS recipientSessionId,
 type,chain_id AS chainId,causation_id AS causationId,hop,body,body_bytes AS bodyBytes,status,
 request_id AS requestId,ask_expires_at AS askExpiresAt,ask_id AS askId,
 created_at AS createdAt,delivered_at AS deliveredAt`

export class BusRepository {
  readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  transaction<T>(run: SyncCallback<T>): T {
    return withTransaction(this.db, run, { mode: 'immediate' })
  }
  get(id: string): BusMessage | undefined {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM bus_messages WHERE id=?`)
      .get(id) as BusMessage | undefined
  }
  byRequest(sender: string, request: string): BusMessage | undefined {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM bus_messages WHERE sender_session_id=? AND request_id=?`
      )
      .get(sender, request) as BusMessage | undefined
  }
  pending(sessionId: string): BusMessage[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM bus_messages WHERE recipient_session_id=? AND status='queued' ORDER BY seq`
      )
      .all(sessionId) as BusMessage[]
  }
  count(sessionId: string): number {
    return (
      this.db
        .prepare(
          "SELECT COUNT(*) AS n FROM bus_messages WHERE recipient_session_id=? AND status='queued'"
        )
        .get(sessionId) as { n: number }
    ).n
  }
  insert(message: BusMessage): BusMessage {
    this.db
      .prepare(`INSERT INTO bus_messages
      (id,sender_session_id,recipient_session_id,type,chain_id,causation_id,hop,body,body_bytes,status,request_id,ask_expires_at,ask_id,created_at,delivered_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        message.id,
        message.senderSessionId,
        message.recipientSessionId,
        message.type,
        message.chainId,
        message.causationId,
        message.hop,
        message.body,
        message.bodyBytes,
        message.status,
        message.requestId,
        message.askExpiresAt,
        message.askId,
        message.createdAt,
        message.deliveredAt
      )
    return this.get(message.id)!
  }
  markDelivered(id: string, now: string): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET status='delivered',delivered_at=? WHERE id=? AND status='queued'"
      )
      .run(now, id)
  }
  markUndeliverable(sessionId: string, now: string): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET status='undeliverable',delivered_at=? WHERE recipient_session_id=? AND status='queued'"
      )
      .run(now, sessionId)
  }
  recover(liveIds: string[], now: string): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET status='undeliverable',delivered_at=? WHERE status='queued' AND recipient_session_id NOT IN (SELECT value FROM json_each(?))"
      )
      .run(now, JSON.stringify(liveIds))
  }
  cleanup(before: string): void {
    this.db
      .prepare(
        "DELETE FROM bus_messages WHERE status<>'queued' AND delivered_at<?"
      )
      .run(before)
  }
}

import type { DatabaseSync } from 'node:sqlite'
import type { BusMessage, BusStopReason } from '../../shared/bus/types.ts'
import {
  withSavepoint,
  withTransaction,
  type SyncCallback
} from '../db/transaction.ts'

// Alias SQL columns so complete envelopes have one shared representation.
const COLUMNS = `id,seq,sender_session_id AS senderSessionId,recipient_session_id AS recipientSessionId,
 type,chain_id AS chainId,causation_id AS causationId,hop,body,body_bytes AS bodyBytes,status,
 ask_state AS askState,request_id AS requestId,ask_expires_at AS askExpiresAt,ask_id AS askId,
 created_at AS createdAt,delivered_at AS deliveredAt`

interface ChainState {
  hop: number
  pairA: string | null
  pairB: string | null
  pairTurns: number
  reason: BusStopReason | null
}

export class BusRepository {
  readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  transaction<T>(run: SyncCallback<T>): T {
    // A lifecycle event can arrive inside a transaction of another repository on this database.
    return this.db.isTransaction
      ? withSavepoint(this.db, run)
      : withTransaction(this.db, run, { mode: 'immediate' })
  }
  chain(id: string): ChainState | undefined {
    return this.db
      .prepare(
        'SELECT hop, pair_a AS pairA, pair_b AS pairB, pair_turns AS pairTurns, stopped_reason AS reason FROM bus_chains WHERE id=?'
      )
      .get(id) as ChainState | undefined
  }

  saveChain(id: string, state: ChainState, now: string): void {
    this.db
      .prepare(`
      INSERT INTO bus_chains (id,hop,pair_a,pair_b,pair_turns,stopped_reason,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET hop=excluded.hop, pair_a=excluded.pair_a,
        pair_b=excluded.pair_b, pair_turns=excluded.pair_turns,
        stopped_reason=excluded.stopped_reason, updated_at=excluded.updated_at
    `)
      .run(
        id,
        state.hop,
        state.pairA,
        state.pairB,
        state.pairTurns,
        state.reason,
        now,
        now
      )
  }

  resetChain(id: string): void {
    this.db
      .prepare(`
      INSERT INTO bus_chain_resets (chain_id,through_seq)
      SELECT ?, COALESCE(MAX(seq),0) FROM bus_messages WHERE chain_id=?
      ON CONFLICT(chain_id) DO UPDATE SET through_seq=excluded.through_seq
    `)
      .run(id, id)
    this.saveChain(
      id,
      { hop: 0, pairA: null, pairB: null, pairTurns: 0, reason: null },
      new Date().toISOString()
    )
  }

  effectiveHop(message: Pick<BusMessage, 'chainId' | 'seq' | 'hop'>): number {
    const row = this.db
      .prepare(
        'SELECT through_seq AS throughSeq FROM bus_chain_resets WHERE chain_id=?'
      )
      .get(message.chainId) as { throughSeq: number } | undefined
    return row && message.seq <= row.throughSeq ? 0 : message.hop
  }

  openAsks(): BusMessage[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM bus_messages WHERE ask_state='waiting' ORDER BY ask_expires_at,seq`
      )
      .all() as BusMessage[]
  }
  waitingAsks(senderSessionId: string): number {
    return (
      this.db
        .prepare(
          "SELECT COUNT(*) AS n FROM bus_messages WHERE ask_state='waiting' AND sender_session_id=?"
        )
        .get(senderSessionId) as { n: number }
    ).n
  }
  finishAsk(id: string, state: NonNullable<BusMessage['askState']>): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET ask_state=? WHERE id=? AND ask_state='waiting'"
      )
      .run(state, id)
  }
  requeue(id: string): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET status='queued',delivered_at=NULL WHERE id=? AND status='delivered'"
      )
      .run(id)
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
  count(sessionId: string, includeSystem = true): number {
    return (
      this.db
        .prepare(
          "SELECT COUNT(*) AS n FROM bus_messages WHERE recipient_session_id=? AND status='queued' AND (? OR sender_session_id<>'system')"
        )
        .get(sessionId, Number(includeSystem)) as { n: number }
    ).n
  }
  insert(message: BusMessage): BusMessage {
    this.db
      .prepare(`INSERT INTO bus_messages
      (id,sender_session_id,recipient_session_id,type,chain_id,causation_id,hop,body,body_bytes,status,request_id,ask_expires_at,ask_id,created_at,delivered_at,ask_state)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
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
        message.deliveredAt,
        message.askState ?? null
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
  markMessageUndeliverable(id: string, now: string): void {
    this.db
      .prepare(
        "UPDATE bus_messages SET status='undeliverable',delivered_at=? WHERE id=? AND status='queued'"
      )
      .run(now, id)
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
        "DELETE FROM bus_messages WHERE status<>'queued' AND delivered_at<? AND COALESCE(ask_state,'')<>'waiting'"
      )
      .run(before)
    this.db
      .prepare(
        'DELETE FROM bus_chains WHERE updated_at<? AND NOT EXISTS (SELECT 1 FROM bus_messages WHERE chain_id=bus_chains.id)'
      )
      .run(before)
    this.db.exec(
      'DELETE FROM bus_chain_resets WHERE NOT EXISTS (SELECT 1 FROM bus_chains WHERE id=chain_id)'
    )
  }
}

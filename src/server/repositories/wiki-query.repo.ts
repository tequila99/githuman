import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { withSavepoint, type SyncCallback } from '../db/transaction.ts'

export interface WikiQueryReadRow {
  operationId: string
  wikiId: string
  slug: string
  hash: string
  revision: number
  readAt: string
}

export interface WikiQueryOutboxRow {
  operationId: string
  recipientSessionId: string
  body: string | null
  state: 'pending' | 'delivered' | 'unavailable'
  attempts: number
  nextAttemptAt: string | null
  error: string | null
  createdAt: string
  updatedAt: string
  deliveredAt: string | null
}

interface RawReadRow {
  operation_id: string
  wiki_id: string
  slug: string
  hash: string
  revision: number
  read_at: string
}

interface RawOutboxRow {
  operation_id: string
  recipient_session_id: string
  body: string | null
  state: 'pending' | 'delivered' | 'unavailable'
  attempts: number
  next_attempt_at: string | null
  error: string | null
  created_at: string
  updated_at: string
  delivered_at: string | null
}

function readRow(row: RawReadRow): WikiQueryReadRow {
  return {
    operationId: row.operation_id,
    wikiId: row.wiki_id,
    slug: row.slug,
    hash: row.hash,
    revision: row.revision,
    readAt: row.read_at
  }
}

function outboxRow(row: RawOutboxRow): WikiQueryOutboxRow {
  return {
    operationId: row.operation_id,
    recipientSessionId: row.recipient_session_id,
    body: row.body,
    state: row.state,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deliveredAt: row.delivered_at
  }
}

/** Read audit and durable delivery outbox of a query (ADR 0152). */
export class WikiQueryRepository {
  private readonly db: DatabaseSync
  private readonly statements = new Map<string, StatementSync>()
  constructor(db: DatabaseSync) {
    this.db = db
  }
  private statement(sql: string): StatementSync {
    let prepared = this.statements.get(sql)
    if (!prepared) {
      prepared = this.db.prepare(sql)
      this.statements.set(sql, prepared)
    }
    return prepared
  }
  transaction<T>(run: SyncCallback<T>): T {
    return withSavepoint(this.db, run)
  }

  recordRead(row: WikiQueryReadRow): void {
    this.statement(
      'INSERT INTO wiki_query_reads(operation_id,wiki_id,slug,hash,revision,read_at) VALUES(?,?,?,?,?,?) ON CONFLICT(operation_id,wiki_id,slug,hash) DO UPDATE SET revision=excluded.revision,read_at=excluded.read_at'
    ).run(
      row.operationId,
      row.wikiId,
      row.slug,
      row.hash,
      row.revision,
      row.readAt
    )
  }
  reads(operationId: string): WikiQueryReadRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_query_reads WHERE operation_id=? ORDER BY read_at, slug'
      ).all(operationId) as unknown as RawReadRow[]
    ).map(readRow)
  }

  putOutbox(row: WikiQueryOutboxRow): void {
    this.statement(
      'INSERT INTO wiki_query_outbox(operation_id,recipient_session_id,body,state,attempts,next_attempt_at,error,created_at,updated_at,delivered_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(operation_id) DO UPDATE SET body=excluded.body,state=excluded.state,attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,error=excluded.error,updated_at=excluded.updated_at,delivered_at=excluded.delivered_at'
    ).run(
      row.operationId,
      row.recipientSessionId,
      row.body,
      row.state,
      row.attempts,
      row.nextAttemptAt,
      row.error,
      row.createdAt,
      row.updatedAt,
      row.deliveredAt
    )
  }
  outbox(operationId: string): WikiQueryOutboxRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_query_outbox WHERE operation_id=?'
    ).get(operationId) as RawOutboxRow | undefined
    return row && outboxRow(row)
  }
  pendingOutbox(): WikiQueryOutboxRow[] {
    return (
      this.statement(
        "SELECT * FROM wiki_query_outbox WHERE state='pending' ORDER BY created_at"
      ).all() as unknown as RawOutboxRow[]
    ).map(outboxRow)
  }
  markDelivered(operationId: string, at: string): void {
    this.statement(
      "UPDATE wiki_query_outbox SET state='delivered',body=NULL,error=NULL,next_attempt_at=NULL,delivered_at=?,updated_at=? WHERE operation_id=?"
    ).run(at, at, operationId)
  }
  markUnavailable(operationId: string, error: string, at: string): void {
    this.statement(
      "UPDATE wiki_query_outbox SET state='unavailable',body=NULL,error=?,next_attempt_at=NULL,updated_at=? WHERE operation_id=?"
    ).run(error, at, operationId)
  }
  retryOutbox(
    operationId: string,
    error: string,
    nextAttemptAt: string,
    at: string
  ): void {
    this.statement(
      "UPDATE wiki_query_outbox SET attempts=attempts+1,error=?,next_attempt_at=?,updated_at=? WHERE operation_id=? AND state='pending'"
    ).run(error, nextAttemptAt, at, operationId)
  }
}

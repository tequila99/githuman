import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { withSavepoint, type SyncCallback } from '../db/transaction.ts'
import type {
  WikiIngestReceipt,
  WikiOperationKind,
  WikiOperationState,
  WikiOperationTargetState
} from '../../shared/wiki/types.ts'
import type { WikiLintEdit, WikiPageType } from '../../shared/wiki/types.ts'

export interface WikiOperationRow {
  id: string
  kind: WikiOperationKind
  state: WikiOperationState
  phase: string
  requestId: string
  requestDigest: string
  deduplication: 'content' | 'note'
  wikiIds: string[]
  question: string | null
  sourceKind: 'note' | 'query-answer'
  currentWikiId: string | null
  noteRef: { storageId: string; noteId: string; path?: string } | null
  sourceId: string | null
  sourceOriginId: string | null
  sourceFile: string | null
  sourceText: string | null
  sourceHash: string | null
  sourceNotePath: string | null
  presetId: string | null
  launch: unknown
  sessionId: string | null
  requester: unknown
  routeProposal: unknown
  result: unknown
  answerText: string | null
  answerHash: string | null
  citations: unknown
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  expiresAt: string | null
}

export interface WikiOperationTargetRow {
  operationId: string
  wikiId: string
  state: WikiOperationTargetState
  phase: string
  sourceId: string | null
  receipt: WikiIngestReceipt | null
  error: string | null
  updatedAt: string
}

/** What a lint librarian staged for a page. The server derives it, never the model. */
export interface WikiDraftLint {
  /** Edits that this draft applies, for the report. */
  edits: WikiLintEdit[]
  /** Set on the target page of a merge. */
  merge?: { from: string[] }
  /** Set on a page that a merge removes. */
  mergedInto?: string
}

export interface WikiDraftPayload {
  title: string
  type: WikiPageType
  tags: string[]
  sources: string[]
  body: string
  lint?: WikiDraftLint
}

export interface WikiDraftRow {
  operationId: string
  wikiId: string
  slug: string
  payload: WikiDraftPayload
  baseHash: string | null
  isNew: boolean
}

export interface WikiSourceRow {
  id: string
  wikiId: string
  file: string
  kind: 'note' | 'query-answer'
  noteStorageId: string | null
  noteId: string | null
  notePath: string | null
  queryOperationId: string | null
  answerHash: string | null
  contentHash: string
  images: { href: string; hash: string | null }[]
  createdAt: string
}

export interface WikiIntentFile {
  name: string
  beforeHash: string | null
  /** Null removes the file (a merged page of a lint). */
  afterHash: string | null
  text: string
}

export interface WikiWriteIntentRow {
  id: string
  operationId: string
  wikiId: string
  files: WikiIntentFile[]
  decision: boolean
  state: 'prepared' | 'committed' | 'aborted'
  createdAt: string
  updatedAt: string
}

interface RawOperationRow {
  id: string
  kind: WikiOperationKind
  state: WikiOperationState
  phase: string
  request_id: string
  request_digest: string
  deduplication: WikiOperationRow['deduplication']
  wiki_ids: string
  question: string | null
  source_kind: 'note' | 'query-answer'
  current_wiki_id: string | null
  note_ref: string | null
  source_id: string | null
  source_origin_id: string | null
  source_file: string | null
  source_text: string | null
  source_hash: string | null
  source_note_path: string | null
  preset_id: string | null
  launch: string | null
  session_id: string | null
  requester: string | null
  route_proposal: string | null
  result: string | null
  answer_text: string | null
  answer_hash: string | null
  citations: string | null
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
  expires_at: string | null
}

interface RawTargetRow {
  operation_id: string
  wiki_id: string
  state: WikiOperationTargetState
  phase: string
  source_id: string | null
  receipt: string | null
  error: string | null
  updated_at: string
}

interface RawDraftRow {
  operation_id: string
  wiki_id: string
  slug: string
  payload: string
  base_hash: string | null
  is_new: number
}

interface RawSourceRow {
  id: string
  wiki_id: string
  file: string
  kind: 'note' | 'query-answer'
  note_storage_id: string | null
  note_id: string | null
  note_path: string | null
  query_operation_id: string | null
  answer_hash: string | null
  content_hash: string
  images: string
  created_at: string
}

interface RawIntentRow {
  id: string
  operation_id: string
  wiki_id: string
  files: string
  decision: number
  state: 'prepared' | 'committed' | 'aborted'
  created_at: string
  updated_at: string
}

function json(value: string | null): unknown {
  return value === null ? null : JSON.parse(value)
}

function operationRow(row: RawOperationRow): WikiOperationRow {
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    phase: row.phase,
    requestId: row.request_id,
    requestDigest: row.request_digest,
    deduplication: row.deduplication,
    wikiIds: JSON.parse(row.wiki_ids) as string[],
    question: row.question,
    sourceKind: row.source_kind,
    currentWikiId: row.current_wiki_id,
    noteRef: json(row.note_ref) as WikiOperationRow['noteRef'],
    sourceId: row.source_id,
    sourceOriginId: row.source_origin_id,
    sourceFile: row.source_file,
    sourceText: row.source_text,
    sourceHash: row.source_hash,
    sourceNotePath: row.source_note_path,
    presetId: row.preset_id,
    launch: json(row.launch),
    sessionId: row.session_id,
    requester: json(row.requester),
    routeProposal: json(row.route_proposal),
    result: json(row.result),
    answerText: row.answer_text,
    answerHash: row.answer_hash,
    citations: json(row.citations),
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    expiresAt: row.expires_at
  }
}

function targetRow(row: RawTargetRow): WikiOperationTargetRow {
  return {
    operationId: row.operation_id,
    wikiId: row.wiki_id,
    state: row.state,
    phase: row.phase,
    sourceId: row.source_id,
    receipt: json(row.receipt) as WikiOperationTargetRow['receipt'],
    error: row.error,
    updatedAt: row.updated_at
  }
}

function draftRow(row: RawDraftRow): WikiDraftRow {
  return {
    operationId: row.operation_id,
    wikiId: row.wiki_id,
    slug: row.slug,
    payload: JSON.parse(row.payload) as WikiDraftPayload,
    baseHash: row.base_hash,
    isNew: Boolean(row.is_new)
  }
}

function sourceRow(row: RawSourceRow): WikiSourceRow {
  return {
    id: row.id,
    wikiId: row.wiki_id,
    file: row.file,
    kind: row.kind,
    noteStorageId: row.note_storage_id,
    noteId: row.note_id,
    notePath: row.note_path,
    queryOperationId: row.query_operation_id,
    answerHash: row.answer_hash,
    contentHash: row.content_hash,
    images: JSON.parse(row.images) as WikiSourceRow['images'],
    createdAt: row.created_at
  }
}

function intentRow(row: RawIntentRow): WikiWriteIntentRow {
  return {
    id: row.id,
    operationId: row.operation_id,
    wikiId: row.wiki_id,
    files: JSON.parse(row.files) as WikiIntentFile[],
    decision: Boolean(row.decision),
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/** Catalog of ingest operations, their private drafts and write intents. */
export class WikiIngestRepository {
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

  // Operations

  operation(id: string): WikiOperationRow | undefined {
    const row = this.statement('SELECT * FROM wiki_operations WHERE id=?').get(
      id
    ) as RawOperationRow | undefined
    return row && operationRow(row)
  }
  operationByRequest(requestId: string): WikiOperationRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_operations WHERE request_id=?'
    ).get(requestId) as RawOperationRow | undefined
    return row && operationRow(row)
  }
  operations(): WikiOperationRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_operations ORDER BY created_at, id'
      ).all() as unknown as RawOperationRow[]
    ).map(operationRow)
  }
  insertOperation(row: WikiOperationRow): void {
    this.statement(
      'INSERT INTO wiki_operations(id,kind,state,phase,request_id,request_digest,deduplication,wiki_ids,question,source_kind,current_wiki_id,note_ref,source_id,source_origin_id,source_file,source_text,source_hash,source_note_path,preset_id,launch,session_id,requester,route_proposal,result,answer_text,answer_hash,citations,error,created_at,started_at,finished_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      row.id,
      row.kind,
      row.state,
      row.phase,
      row.requestId,
      row.requestDigest,
      row.deduplication,
      JSON.stringify(row.wikiIds),
      row.question,
      row.sourceKind,
      row.currentWikiId,
      row.noteRef && JSON.stringify(row.noteRef),
      row.sourceId,
      row.sourceOriginId,
      row.sourceFile,
      row.sourceText,
      row.sourceHash,
      row.sourceNotePath,
      row.presetId,
      row.launch === null ? null : JSON.stringify(row.launch),
      row.sessionId,
      row.requester === null ? null : JSON.stringify(row.requester),
      row.routeProposal === null ? null : JSON.stringify(row.routeProposal),
      row.result === null ? null : JSON.stringify(row.result),
      row.answerText,
      row.answerHash,
      row.citations === null ? null : JSON.stringify(row.citations),
      row.error,
      row.createdAt,
      row.startedAt,
      row.finishedAt,
      row.expiresAt
    )
  }
  updateOperation(
    id: string,
    values: Partial<{
      state: WikiOperationState
      phase: string
      wikiIds: string[]
      question: string | null
      sourceKind: 'note' | 'query-answer'
      currentWikiId: string | null
      sourceId: string | null
      sourceOriginId: string | null
      sourceFile: string | null
      sourceText: string | null
      sourceHash: string | null
      sourceNotePath: string | null
      presetId: string | null
      launch: unknown
      sessionId: string | null
      routeProposal: unknown
      result: unknown
      answerText: string | null
      answerHash: string | null
      citations: unknown
      error: string | null
      startedAt: string | null
      finishedAt: string | null
      expiresAt: string | null
    }>
  ): void {
    const columns: Record<string, string> = {
      state: 'state',
      phase: 'phase',
      wikiIds: 'wiki_ids',
      question: 'question',
      sourceKind: 'source_kind',
      currentWikiId: 'current_wiki_id',
      sourceId: 'source_id',
      sourceOriginId: 'source_origin_id',
      sourceFile: 'source_file',
      sourceText: 'source_text',
      sourceHash: 'source_hash',
      sourceNotePath: 'source_note_path',
      presetId: 'preset_id',
      launch: 'launch',
      sessionId: 'session_id',
      routeProposal: 'route_proposal',
      result: 'result',
      answerText: 'answer_text',
      answerHash: 'answer_hash',
      citations: 'citations',
      error: 'error',
      startedAt: 'started_at',
      finishedAt: 'finished_at',
      expiresAt: 'expires_at'
    }
    const entries = Object.entries(values)
    if (!entries.length) return
    const jsonColumns = new Set([
      'wikiIds',
      'launch',
      'routeProposal',
      'result',
      'citations'
    ])
    const params = entries.map(([key, value]) => {
      if (value === null || !jsonColumns.has(key)) {
        return value as string | number | null
      }
      return JSON.stringify(value)
    })
    this.statement(
      `UPDATE wiki_operations SET ${entries.map(([key]) => `${columns[key]}=?`).join(',')} WHERE id=?`
    ).run(...params, id)
  }

  // Targets and receipts

  targets(operationId: string): WikiOperationTargetRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_operation_targets WHERE operation_id=? ORDER BY rowid'
      ).all(operationId) as unknown as RawTargetRow[]
    ).map(targetRow)
  }
  /** Targets of every operation that still refer to this wiki. */
  targetsForWiki(wikiId: string): WikiOperationTargetRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_operation_targets WHERE wiki_id=? AND state NOT IN (?,?,?) ORDER BY updated_at'
      ).all(
        wikiId,
        'committed',
        'skipped',
        'cancelled'
      ) as unknown as RawTargetRow[]
    ).map(targetRow)
  }
  target(
    operationId: string,
    wikiId: string
  ): WikiOperationTargetRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_operation_targets WHERE operation_id=? AND wiki_id=?'
    ).get(operationId, wikiId) as RawTargetRow | undefined
    return row && targetRow(row)
  }
  putTargets(rows: WikiOperationTargetRow[]): void {
    this.transaction(() => {
      for (const row of rows) this.putTarget(row)
    })
  }
  putTarget(row: WikiOperationTargetRow): void {
    this.statement(
      'INSERT INTO wiki_operation_targets(operation_id,wiki_id,state,phase,source_id,receipt,error,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(operation_id,wiki_id) DO UPDATE SET state=excluded.state,phase=excluded.phase,source_id=excluded.source_id,receipt=excluded.receipt,error=excluded.error,updated_at=excluded.updated_at'
    ).run(
      row.operationId,
      row.wikiId,
      row.state,
      row.phase,
      row.sourceId,
      row.receipt && JSON.stringify(row.receipt),
      row.error,
      row.updatedAt
    )
  }

  // Private drafts

  drafts(operationId: string, wikiId: string): WikiDraftRow[] {
    return (
      this.statement(
        'SELECT * FROM wiki_operation_drafts WHERE operation_id=? AND wiki_id=? ORDER BY slug'
      ).all(operationId, wikiId) as unknown as RawDraftRow[]
    ).map(draftRow)
  }
  draft(
    operationId: string,
    wikiId: string,
    slug: string
  ): WikiDraftRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_operation_drafts WHERE operation_id=? AND wiki_id=? AND slug=?'
    ).get(operationId, wikiId, slug) as RawDraftRow | undefined
    return row && draftRow(row)
  }
  putDraft(row: WikiDraftRow): void {
    this.statement(
      'INSERT INTO wiki_operation_drafts(operation_id,wiki_id,slug,payload,base_hash,is_new) VALUES(?,?,?,?,?,?) ON CONFLICT(operation_id,wiki_id,slug) DO UPDATE SET payload=excluded.payload,base_hash=excluded.base_hash,is_new=excluded.is_new'
    ).run(
      row.operationId,
      row.wikiId,
      row.slug,
      JSON.stringify(row.payload),
      row.baseHash,
      Number(row.isNew)
    )
  }
  clearDrafts(operationId: string, wikiId: string): void {
    this.statement(
      'DELETE FROM wiki_operation_drafts WHERE operation_id=? AND wiki_id=?'
    ).run(operationId, wikiId)
  }

  // Source reads

  /** Marks the end of the contiguous range that the agent has read. */
  markRead(operationId: string, sourceId: string, readUntil: number): void {
    const current = this.statement(
      'SELECT read_until FROM wiki_source_reads WHERE operation_id=? AND source_id=?'
    ).get(operationId, sourceId) as { read_until: number } | undefined
    const next = Math.max(current?.read_until ?? 0, readUntil)
    this.statement(
      'INSERT INTO wiki_source_reads(operation_id,source_id,read_until) VALUES(?,?,?) ON CONFLICT(operation_id,source_id) DO UPDATE SET read_until=excluded.read_until'
    ).run(operationId, sourceId, next)
  }
  readUntil(operationId: string, sourceId: string): number {
    const row = this.statement(
      'SELECT read_until FROM wiki_source_reads WHERE operation_id=? AND source_id=?'
    ).get(operationId, sourceId) as { read_until: number } | undefined
    return row?.read_until ?? 0
  }

  // Committed sources

  source(id: string): WikiSourceRow | undefined {
    const row = this.statement('SELECT * FROM wiki_sources WHERE id=?').get(
      id
    ) as RawSourceRow | undefined
    return row && sourceRow(row)
  }
  publishedNoteIds(wikiId: string, storageId: string): Set<string> {
    const rows = this.statement(
      'SELECT DISTINCT note_id FROM wiki_sources WHERE wiki_id=? AND note_storage_id=? AND note_id IS NOT NULL'
    ).all(wikiId, storageId) as { note_id: string }[]
    return new Set(rows.map(row => row.note_id))
  }

  duplicateNote(operation: WikiOperationRow, wikiId: string) {
    if (!operation.noteRef || !operation.sourceHash) return undefined
    const { storageId, noteId } = operation.noteRef
    return operation.deduplication === 'note'
      ? this.latestSource(wikiId, storageId, noteId)
      : this.sourceByDedup(wikiId, storageId, noteId, operation.sourceHash)
  }

  sourceByDedup(
    wikiId: string,
    storageId: string,
    noteId: string,
    contentHash: string
  ): WikiSourceRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_sources WHERE wiki_id=? AND note_storage_id=? AND note_id=? AND content_hash=? ORDER BY created_at LIMIT 1'
    ).get(wikiId, storageId, noteId, contentHash) as RawSourceRow | undefined
    return row && sourceRow(row)
  }
  sourceByQuery(
    wikiId: string,
    queryOperationId: string,
    answerHash: string
  ): WikiSourceRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_sources WHERE wiki_id=? AND query_operation_id=? AND answer_hash=? ORDER BY created_at LIMIT 1'
    ).get(wikiId, queryOperationId, answerHash) as RawSourceRow | undefined
    return row && sourceRow(row)
  }
  latestSource(
    wikiId: string,
    storageId: string,
    noteId: string
  ): WikiSourceRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_sources WHERE wiki_id=? AND note_storage_id=? AND note_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1'
    ).get(wikiId, storageId, noteId) as RawSourceRow | undefined
    return row && sourceRow(row)
  }
  putSource(row: WikiSourceRow): void {
    this.statement(
      'INSERT INTO wiki_sources(id,wiki_id,file,kind,note_storage_id,note_id,note_path,query_operation_id,answer_hash,content_hash,images,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      row.id,
      row.wikiId,
      row.file,
      row.kind,
      row.noteStorageId,
      row.noteId,
      row.notePath,
      row.queryOperationId,
      row.answerHash,
      row.contentHash,
      JSON.stringify(row.images),
      row.createdAt
    )
  }

  // Write intents

  intent(id: string): WikiWriteIntentRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_write_intents WHERE id=?'
    ).get(id) as RawIntentRow | undefined
    return row && intentRow(row)
  }
  pendingIntents(): WikiWriteIntentRow[] {
    return (
      this.statement(
        "SELECT * FROM wiki_write_intents WHERE state<>'committed' ORDER BY created_at, id"
      ).all() as unknown as RawIntentRow[]
    ).map(intentRow)
  }
  insertIntent(row: WikiWriteIntentRow): void {
    this.statement(
      'INSERT INTO wiki_write_intents(id,operation_id,wiki_id,files,decision,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)'
    ).run(
      row.id,
      row.operationId,
      row.wikiId,
      JSON.stringify(row.files),
      Number(row.decision),
      row.state,
      row.createdAt,
      row.updatedAt
    )
  }
  /** The durable decision. The intent is published even after a restart. */
  decide(id: string, at: string): void {
    this.statement(
      'UPDATE wiki_write_intents SET decision=1,updated_at=? WHERE id=?'
    ).run(at, id)
  }
  finishIntent(id: string, at: string): void {
    this.statement(
      "UPDATE wiki_write_intents SET state='committed',updated_at=? WHERE id=?"
    ).run(at, id)
  }
}

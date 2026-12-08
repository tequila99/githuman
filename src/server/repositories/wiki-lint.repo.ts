import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type {
  WikiCheck,
  WikiFinding,
  WikiLintEdit,
  WikiLintReportKind,
  WikiLintSemanticStatus
} from '../../shared/wiki/types.ts'

export type WikiCheckState =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'interrupted'

export interface WikiCheckRow {
  id: string
  wikiId: string
  requestId: string
  requestDigest: string
  state: WikiCheckState
  result: WikiCheck | null
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

export interface WikiLintReportRow {
  wikiId: string
  kind: WikiLintReportKind
  operationId: string
  /** Start of the analysis. An older analysis never replaces a newer report. */
  analysisStartedAt: string
  createdAt: string
  evaluatedManifest: string
  committedManifest: string | null
  preFindings: WikiFinding[]
  postFindings: WikiFinding[]
  edits: WikiLintEdit[]
  semanticStatus: WikiLintSemanticStatus
  semanticText: string | null
}

interface RawCheckRow {
  id: string
  wiki_id: string
  request_id: string
  request_digest: string
  state: WikiCheckState
  result: string | null
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

interface RawReportRow {
  wiki_id: string
  kind: WikiLintReportKind
  operation_id: string
  analysis_started_at: string
  created_at: string
  evaluated_manifest: string
  committed_manifest: string | null
  pre_findings: string
  post_findings: string
  edits: string
  semantic_status: WikiLintSemanticStatus
  semantic_text: string | null
}

function checkRow(row: RawCheckRow): WikiCheckRow {
  return {
    id: row.id,
    wikiId: row.wiki_id,
    requestId: row.request_id,
    requestDigest: row.request_digest,
    state: row.state,
    result: row.result ? (JSON.parse(row.result) as WikiCheck) : null,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  }
}

function reportRow(row: RawReportRow): WikiLintReportRow {
  return {
    wikiId: row.wiki_id,
    kind: row.kind,
    operationId: row.operation_id,
    analysisStartedAt: row.analysis_started_at,
    createdAt: row.created_at,
    evaluatedManifest: row.evaluated_manifest,
    committedManifest: row.committed_manifest,
    preFindings: JSON.parse(row.pre_findings) as WikiFinding[],
    postFindings: JSON.parse(row.post_findings) as WikiFinding[],
    edits: JSON.parse(row.edits) as WikiLintEdit[],
    semanticStatus: row.semantic_status,
    semanticText: row.semantic_text
  }
}

/** Structure checks and the last permanent lint report of each wiki (ADR 0153). */
export class WikiLintRepository {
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

  insertCheck(row: WikiCheckRow): void {
    this.statement(
      'INSERT INTO wiki_checks(id,wiki_id,request_id,request_digest,state,result,error,created_at,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
    ).run(
      row.id,
      row.wikiId,
      row.requestId,
      row.requestDigest,
      row.state,
      row.result ? JSON.stringify(row.result) : null,
      row.error,
      row.createdAt,
      row.startedAt,
      row.finishedAt
    )
  }
  updateCheck(
    id: string,
    patch: Partial<
      Pick<
        WikiCheckRow,
        'state' | 'result' | 'error' | 'startedAt' | 'finishedAt'
      >
    >
  ): void {
    this.statement(
      'UPDATE wiki_checks SET state=COALESCE(?,state), result=COALESCE(?,result), error=COALESCE(?,error), started_at=COALESCE(?,started_at), finished_at=COALESCE(?,finished_at) WHERE id=?'
    ).run(
      patch.state ?? null,
      patch.result ? JSON.stringify(patch.result) : null,
      patch.error ?? null,
      patch.startedAt ?? null,
      patch.finishedAt ?? null,
      id
    )
  }
  check(id: string): WikiCheckRow | undefined {
    const row = this.statement('SELECT * FROM wiki_checks WHERE id=?').get(
      id
    ) as RawCheckRow | undefined
    return row && checkRow(row)
  }
  checkByRequest(requestId: string): WikiCheckRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_checks WHERE request_id=?'
    ).get(requestId) as RawCheckRow | undefined
    return row && checkRow(row)
  }
  unfinishedChecks(): WikiCheckRow[] {
    return (
      this.statement(
        "SELECT * FROM wiki_checks WHERE state IN ('queued','running')"
      ).all() as unknown as RawCheckRow[]
    ).map(checkRow)
  }

  report(wikiId: string): WikiLintReportRow | undefined {
    const row = this.statement(
      'SELECT * FROM wiki_lint_reports WHERE wiki_id=?'
    ).get(wikiId) as RawReportRow | undefined
    return row && reportRow(row)
  }
  /**
   * Stores the report unless a newer analysis already wrote one. The compare
   * runs in SQL, so two writers cannot both pass it. Returns true when stored.
   */
  putReport(row: WikiLintReportRow): boolean {
    const result = this.statement(
      `INSERT INTO wiki_lint_reports(wiki_id,kind,operation_id,analysis_started_at,created_at,evaluated_manifest,committed_manifest,pre_findings,post_findings,edits,semantic_status,semantic_text)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(wiki_id) DO UPDATE SET kind=excluded.kind, operation_id=excluded.operation_id, analysis_started_at=excluded.analysis_started_at, created_at=excluded.created_at, evaluated_manifest=excluded.evaluated_manifest, committed_manifest=excluded.committed_manifest, pre_findings=excluded.pre_findings, post_findings=excluded.post_findings, edits=excluded.edits, semantic_status=excluded.semantic_status, semantic_text=excluded.semantic_text
       WHERE excluded.analysis_started_at >= wiki_lint_reports.analysis_started_at`
    ).run(
      row.wikiId,
      row.kind,
      row.operationId,
      row.analysisStartedAt,
      row.createdAt,
      row.evaluatedManifest,
      row.committedManifest,
      JSON.stringify(row.preFindings),
      JSON.stringify(row.postFindings),
      JSON.stringify(row.edits),
      row.semanticStatus,
      row.semanticText
    )
    return Number(result.changes) === 1
  }
}

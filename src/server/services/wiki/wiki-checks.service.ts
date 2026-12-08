import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson } from '../../../shared/utils/canonical-json.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'
import type {
  WikiCheck,
  WikiCheckOperation,
  WikiLintEdit,
  WikiLintFindingsPage,
  WikiLintReport
} from '../../../shared/wiki/types.ts'
import {
  WikiLintRepository,
  type WikiCheckRow
} from '../../repositories/wiki-lint.repo.ts'
import {
  WikiConflictError,
  WikiOperationNotFoundError
} from '../../errors/wiki.ts'
import { sha256Hex } from '../../utils/hash.ts'
import type { WikiService } from './wiki.service.ts'

// Default page size of report findings.
const REPORT_PAGE = 50
// Text of a check that the server lost at a restart.
const RESTART_ERROR = 'The server restarted during the check.'

export interface WikiChecksOptions {
  db: DatabaseSync
  wiki: WikiService
  now?: () => Date
}

/**
 * Structure checks (ADR 0153). A check uses the queue of its wiki and no
 * librarian slot, so it works without agents. A finished check stores the
 * last structure report of the wiki.
 */
export class WikiChecksService {
  private readonly wiki: WikiService
  private readonly repo: WikiLintRepository
  private readonly now: () => Date

  constructor(options: WikiChecksOptions) {
    this.wiki = options.wiki
    this.repo = new WikiLintRepository(options.db)
    this.now = options.now ?? (() => new Date())
  }

  /** A restart ends every check that did not finish. */
  recover(): void {
    const at = this.now().toISOString()
    for (const row of this.repo.unfinishedChecks()) {
      this.repo.updateCheck(row.id, {
        state: 'interrupted',
        error: RESTART_ERROR,
        finishedAt: at
      })
    }
  }

  /** Accepts a check. A repeated requestId returns the same operation. */
  async start(wikiId: string, requestId: string): Promise<WikiCheckOperation> {
    await this.wiki.get(wikiId)
    const digest = sha256Hex(canonicalJson({ kind: 'check', wikiId }))
    const existing = this.repo.checkByRequest(requestId)
    if (existing) {
      if (existing.requestDigest !== digest) {
        throw new WikiConflictError(
          'This requestId was used with other parameters.'
        )
      }
      return this.view(existing)
    }
    const row: WikiCheckRow = {
      id: randomUUID(),
      wikiId,
      requestId,
      requestDigest: digest,
      state: 'queued',
      result: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null
    }
    this.repo.insertCheck(row)
    void this.wiki.scheduleOperation(wikiId, () => this.run(row.id, wikiId))
    return this.view(row)
  }

  /** Last permanent report of a wiki, with a marker when the wiki changed. */
  async report(wikiId: string): Promise<WikiLintReport> {
    await this.wiki.get(wikiId)
    const row = this.repo.report(wikiId)
    if (!row) throw new WikiOperationNotFoundError('No lint report yet.')
    const current = await this.wiki.manifest(wikiId)
    const reference = row.committedManifest ?? row.evaluatedManifest
    return {
      wikiId,
      kind: row.kind,
      operationId: row.operationId,
      createdAt: row.createdAt,
      analysisStartedAt: row.analysisStartedAt,
      committed: row.committedManifest !== null,
      stale: current !== reference,
      preTotal: row.preFindings.length,
      postTotal: row.postFindings.length,
      edits: row.edits,
      semanticStatus: row.semanticStatus,
      semanticText: row.semanticText
    }
  }

  /** One page of the findings that the report keeps. Nothing is cut. */
  async reportFindings(
    wikiId: string,
    phase: 'pre' | 'post',
    offset = 0,
    limit = REPORT_PAGE
  ): Promise<WikiLintFindingsPage> {
    await this.wiki.get(wikiId)
    const row = this.repo.report(wikiId)
    if (!row) throw new WikiOperationNotFoundError('No lint report yet.')
    const all = phase === 'pre' ? row.preFindings : row.postFindings
    const findings = all.slice(offset, offset + limit)
    return {
      phase,
      total: all.length,
      offset,
      nextOffset:
        offset + findings.length < all.length ? offset + findings.length : null,
      findings
    }
  }

  get(wikiId: string, id: string): WikiCheckOperation {
    const row = this.repo.check(id)
    if (!row || row.wikiId !== wikiId) {
      throw new WikiOperationNotFoundError('Check not found.')
    }
    return this.view(row)
  }

  private async run(id: string, wikiId: string): Promise<void> {
    const startedAt = this.now().toISOString()
    try {
      this.repo.updateCheck(id, { state: 'running', startedAt })
      const check = await this.wiki.check(wikiId)
      const manifest = await this.wiki.manifest(wikiId)
      // The report is the last structure view. A newer analysis keeps its own.
      this.repo.putReport({
        wikiId,
        kind: 'structure',
        operationId: id,
        analysisStartedAt: startedAt,
        createdAt: this.now().toISOString(),
        evaluatedManifest: manifest,
        committedManifest: null,
        preFindings: check.findings,
        postFindings: check.findings,
        edits: checkEdits(check),
        semanticStatus: 'none',
        semanticText: null
      })
      this.repo.updateCheck(id, {
        state: 'completed',
        result: check,
        finishedAt: this.now().toISOString()
      })
    } catch (error) {
      this.repo.updateCheck(id, {
        state: 'failed',
        error: errorMessage(error),
        finishedAt: this.now().toISOString()
      })
    }
  }

  private view(row: WikiCheckRow): WikiCheckOperation {
    return {
      id: row.id,
      wikiId: row.wikiId,
      state: row.state,
      check: row.result,
      error: row.error,
      createdAt: row.createdAt,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt
    }
  }
}

/** Edits that a level 1 check made on its own. */
function checkEdits(check: WikiCheck): WikiLintEdit[] {
  return [
    ...check.fixedPages.map(slug => ({
      kind: 'title_restored' as const,
      slug,
      detail: 'The title was restored from the first heading.'
    })),
    ...(check.indexRebuilt
      ? [
          {
            kind: 'index_rebuilt' as const,
            slug: 'index',
            detail: 'The index was rebuilt.'
          }
        ]
      : [])
  ]
}

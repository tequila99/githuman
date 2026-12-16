import { Type } from '@sinclair/typebox'
import { Nullable, LiteralUnion } from '../utils/schemas.ts'
import { UUID_PATTERN_SOURCE } from '../utils/is-uuid.ts'
import { WIKI_MERGE_MAX_SOURCES } from './merge.ts'
import { WIKI_SEE_ALSO_MAX_TARGETS } from './structural-edit.ts'
import {
  WIKI_ANSWER_MAX_BYTES,
  WIKI_DESCRIPTION_MAX,
  WIKI_FINDING_CODES,
  WIKI_GRAPH_NODE_KINDS,
  WIKI_INSTRUCTIONS_MAX,
  WIKI_LANGUAGES,
  WIKI_LINT_EDIT_KINDS,
  WIKI_LIST_LIMIT_MAX,
  WIKI_MAX_CITATIONS,
  WIKI_NAME_MAX,
  WIKI_NEW_PAGE_LIMIT_MAX,
  WIKI_PAGE_TYPES,
  WIKI_QUESTION_MAX,
  WIKI_SEARCH_QUERY_MAX,
  WIKI_SLUG_MAX,
  WIKI_SLUG_PATTERN,
  WIKI_SNAPSHOT_FILE_PATTERN,
  WIKI_SOURCE_MARKDOWN_MAX,
  WIKI_SOURCE_TITLE_MAX
} from './constants.ts'

const WikiId = Type.String({
  pattern: UUID_PATTERN_SOURCE,
  description: 'Stable wiki UUID. It does not change after a rename.'
})
const Slug = Type.String({
  minLength: 1,
  maxLength: WIKI_SLUG_MAX,
  pattern: WIKI_SLUG_PATTERN.source,
  description: 'Page slug: lowercase Latin letters, digits and inner hyphens.'
})
const Name = Type.String({
  minLength: 1,
  maxLength: WIKI_NAME_MAX,
  description: 'Wiki name shown to people and agents.'
})
const Description = Type.String({
  maxLength: WIKI_DESCRIPTION_MAX,
  description: 'What the wiki collects. The librarian reads it.'
})
const Instructions = Type.String({
  maxLength: WIKI_INSTRUCTIONS_MAX,
  description: 'Extra instructions for the librarian. Only the user sets them.'
})
const NewPageLimit = Type.Integer({
  minimum: 1,
  maximum: WIKI_NEW_PAGE_LIMIT_MAX,
  description: 'New pages that one write operation may create.'
})
const Revision = Type.Integer({
  minimum: 1,
  description: 'Catalog revision. Each metadata change increments it.'
})
const Limit = Type.Integer({
  minimum: 1,
  maximum: WIKI_LIST_LIMIT_MAX,
  description: 'Maximum items in this page.'
})
const Cursor = Type.String({
  minLength: 1,
  maxLength: 2048,
  description: 'Opaque cursor from the previous page.'
})
const RequestId = Type.String({
  minLength: 1,
  maxLength: 128,
  description: 'Idempotent command identifier. Reuse it on retry.'
})

export const WikiLanguageSchema = LiteralUnion(WIKI_LANGUAGES, {
  description: 'Language of the wiki pages. It does not change.'
})
export const WikiPageTypeSchema = LiteralUnion(WIKI_PAGE_TYPES, {
  description: 'Type of an ordinary page.'
})

export const WikiSchema = Type.Object(
  {
    id: WikiId,
    name: Name,
    description: Description,
    language: WikiLanguageSchema,
    instructions: Instructions,
    newPageLimit: NewPageLimit,
    dirSlug: Type.String({
      description: 'Directory name in the wiki root. It does not change.'
    }),
    revision: Revision,
    pageCount: Type.Integer({
      minimum: 0,
      description: 'Valid ordinary pages in the projection.'
    }),
    createdAt: Type.String({ description: 'Creation time, ISO 8601 UTC.' }),
    updatedAt: Type.String({
      description: 'Last metadata change time, ISO 8601 UTC.'
    })
  },
  { description: 'Wiki in the catalog.' }
)
export const WikiListSchema = Type.Object(
  {
    wikis: Type.Array(WikiSchema, { description: 'Active wikis by name.' }),
    root: Type.String({ description: 'Absolute path of the wiki root.' })
  },
  { description: 'Wiki catalog.' }
)
export const WikiParams = Type.Object(
  { wikiId: WikiId },
  { additionalProperties: false, description: 'Wiki path parameters.' }
)
export const WikiPageParams = Type.Object(
  { wikiId: WikiId, slug: Slug },
  { additionalProperties: false, description: 'Page path parameters.' }
)
export const WikiSnapshotParams = Type.Object(
  {
    wikiId: WikiId,
    file: Type.String({
      minLength: 4,
      maxLength: WIKI_SLUG_MAX + 3,
      pattern: WIKI_SNAPSHOT_FILE_PATTERN.source,
      description: 'Snapshot file name inside raw/.'
    })
  },
  { additionalProperties: false, description: 'Snapshot path parameters.' }
)

export const CreateWikiBody = Type.Object(
  {
    requestId: RequestId,
    name: Name,
    description: Type.Optional(Description),
    language: WikiLanguageSchema,
    instructions: Type.Optional(Instructions),
    newPageLimit: Type.Optional(NewPageLimit)
  },
  { additionalProperties: false, description: 'Create a wiki.' }
)
export const UpdateWikiBody = Type.Object(
  {
    expectedRevision: Revision,
    name: Type.Optional(Name),
    description: Type.Optional(Description),
    instructions: Type.Optional(Instructions),
    newPageLimit: Type.Optional(NewPageLimit)
  },
  {
    additionalProperties: false,
    description: 'Change wiki metadata. The language cannot change.'
  }
)
export const DeleteWikiQuery = Type.Object(
  {
    confirmName: Name,
    expectedRevision: Revision
  },
  {
    additionalProperties: false,
    description: 'The current name and revision confirm the deletion.'
  }
)
export const WikiListQuery = Type.Object(
  { limit: Type.Optional(Limit), cursor: Type.Optional(Cursor) },
  { additionalProperties: false, description: 'Page list parameters.' }
)

export const WikiPageSummarySchema = Type.Object(
  {
    slug: Type.String({
      description:
        'File name without .md. An invalid page can have an invalid slug.'
    }),
    title: Type.String({ description: 'Page title, or the slug.' }),
    type: Nullable(WikiPageTypeSchema),
    system: Type.Boolean({
      description: 'index, log or a log archive.'
    }),
    valid: Type.Boolean({
      description: 'False when the frontmatter is invalid.'
    }),
    tags: Type.Array(Type.String({ description: 'Tag.' }), {
      description: 'Page tags.'
    }),
    updated: Nullable(
      Type.String({ description: 'Last update from the frontmatter.' })
    )
  },
  { description: 'Page in the page list.' }
)
export const WikiPagesSchema = Type.Object(
  {
    pages: Type.Array(WikiPageSummarySchema, {
      description: 'Pages: system pages first, then by title.'
    }),
    nextCursor: Nullable(Cursor)
  },
  { description: 'Page of the page list.' }
)
export const WikiLinkSchema = Type.Object(
  {
    slug: Type.String({ description: 'Target as written.' }),
    resolved: Type.Boolean({
      description: 'The target is a page of this wiki.'
    })
  },
  { description: 'Outgoing wikilink.' }
)
export const WikiBacklinkSchema = Type.Object(
  {
    slug: Slug,
    title: Type.String({ description: 'Title of the linking page.' })
  },
  { description: 'Page that links to this page.' }
)
export const WikiSourceRefSchema = Type.Object(
  {
    ref: Type.String({ description: 'Value from the sources field.' }),
    kind: Type.Union([Type.Literal('snapshot'), Type.Literal('page')], {
      description: 'raw/<file>.md snapshot or a source page slug.'
    }),
    exists: Type.Boolean({ description: 'The target exists in this wiki.' })
  },
  { description: 'Provenance reference of a page.' }
)
export const WikiPageSchema = Type.Object(
  {
    wikiId: WikiId,
    slug: Slug,
    title: Type.String({ description: 'Page title, or the slug.' }),
    type: Nullable(WikiPageTypeSchema),
    system: Type.Boolean({ description: 'index, log or a log archive.' }),
    valid: Type.Boolean({ description: 'False when the page is invalid.' }),
    errors: Type.Array(Type.String({ description: 'Problem.' }), {
      description: 'Frontmatter problems of an invalid page.'
    }),
    tags: Type.Array(Type.String({ description: 'Tag.' }), {
      description: 'Page tags.'
    }),
    created: Nullable(Type.String({ description: 'Creation time.' })),
    updated: Nullable(Type.String({ description: 'Last update time.' })),
    sources: Type.Array(WikiSourceRefSchema, {
      description: 'Provenance of the page.'
    }),
    body: Type.String({ description: 'Markdown body without frontmatter.' }),
    hash: Type.String({ description: 'SHA-256 of the file.' }),
    revision: Revision,
    links: Type.Array(WikiLinkSchema, { description: 'Outgoing wikilinks.' }),
    backlinks: Type.Array(WikiBacklinkSchema, {
      description: 'Valid ordinary pages that link here.'
    })
  },
  { description: 'Page with metadata and links.' }
)
export const WikiSnapshotSchema = Type.Object(
  {
    wikiId: WikiId,
    file: Type.String({ description: 'Snapshot file name inside raw/.' }),
    body: Type.String({ description: 'Markdown body without frontmatter.' }),
    hash: Type.String({ description: 'SHA-256 of the file.' }),
    intact: Nullable(
      Type.Boolean({
        description:
          'The body matches the recorded hash. Null when no hash is recorded.'
      })
    ),
    note: Nullable(
      Type.Object(
        {
          storageId: Type.String({ description: 'Notes storage UUID.' }),
          noteId: Type.String({ description: 'Note UUID.' }),
          path: Type.String({ description: 'Note path at ingest time.' }),
          exists: Type.Boolean({
            description: 'The note still exists in the notes storage.'
          })
        },
        { description: 'Note that the snapshot was made from.' }
      )
    ),
    ingestedAt: Nullable(Type.String({ description: 'Snapshot time.' }))
  },
  { description: 'Read-only note snapshot.' }
)
export const WikiSearchQuery = Type.Object(
  {
    q: Type.String({
      minLength: 1,
      maxLength: WIKI_SEARCH_QUERY_MAX,
      description: 'Search text.'
    }),
    wikiIds: Type.Optional(
      Type.String({
        maxLength: 3800,
        description: 'Comma-separated wiki UUIDs. Omit to search every wiki.'
      })
    ),
    limit: Type.Optional(Limit),
    cursor: Type.Optional(Cursor)
  },
  { additionalProperties: false, description: 'Full-text search.' }
)
export const WikiSearchItemSchema = Type.Object(
  {
    wikiId: WikiId,
    wikiName: Type.String({ description: 'Wiki name.' }),
    slug: Slug,
    title: Type.String({ description: 'Page title.' }),
    type: WikiPageTypeSchema,
    snippet: Type.String({ description: 'Plain text excerpt.' })
  },
  { description: 'Search hit. Links are local to its wiki.' }
)
export const WikiSearchResultSchema = Type.Object(
  {
    items: Type.Array(WikiSearchItemSchema, {
      description: 'Hits by relevance.'
    }),
    nextCursor: Nullable(Cursor)
  },
  { description: 'Page of search results.' }
)
export const WikiFindingSchema = Type.Object(
  {
    code: LiteralUnion(WIKI_FINDING_CODES, {
      description: 'Stable finding code. WIKI_FINDING_CODES lists them.'
    }),
    severity: Type.Union([Type.Literal('error'), Type.Literal('warning')], {
      description: 'error: broken data. warning: a heuristic.'
    }),
    slug: Nullable(Type.String({ description: 'Page or file concerned.' })),
    target: Nullable(
      Type.String({ description: 'Link target or source reference.' })
    ),
    message: Type.String({ description: 'English explanation.' })
  },
  { description: 'Structure check finding.' }
)
export const WikiCheckSchema = Type.Object(
  {
    wikiId: WikiId,
    findings: Type.Array(WikiFindingSchema, {
      description: 'All findings, ordered by code and page.'
    }),
    indexRebuilt: Type.Boolean({
      description: 'The check wrote a new index.md.'
    }),
    fixedPages: Type.Array(
      Type.String({ description: 'Slug of a page whose title was restored.' }),
      { description: 'Pages whose missing title the check restored from H1.' }
    ),
    checkedAt: Type.String({ description: 'Check time, ISO 8601 UTC.' })
  },
  { description: 'Result of the structure check.' }
)

// MCP inputs reuse the HTTP contracts; a chat cannot set instructions or the limit.
export const WikiToolListBody = Type.Object(
  {},
  { additionalProperties: false, description: 'List wikis.' }
)
export const WikiToolSearchBody = Type.Object(
  {
    query: Type.String({
      minLength: 1,
      maxLength: WIKI_SEARCH_QUERY_MAX,
      description: 'Search text.'
    }),
    wikiIds: Type.Optional(
      Type.Array(WikiId, {
        maxItems: 100,
        uniqueItems: true,
        description: 'Restrict the search to these wikis.'
      })
    ),
    limit: Type.Optional(Limit),
    cursor: Type.Optional(Cursor)
  },
  { additionalProperties: false, description: 'Search wiki pages.' }
)
export const WikiToolGetPageBody = Type.Object(
  { wikiId: WikiId, slug: Slug },
  { additionalProperties: false, description: 'Read one page.' }
)
export const WikiToolReadSnapshotBody = Type.Object(
  {
    wikiId: WikiId,
    file: WikiSnapshotParams.properties.file
  },
  { additionalProperties: false, description: 'Read one note snapshot.' }
)
export const WikiToolCreateBody = Type.Object(
  {
    requestId: RequestId,
    name: Name,
    description: Type.Optional(Description),
    language: WikiLanguageSchema
  },
  { additionalProperties: false, description: 'Create a wiki.' }
)
export const WikiToolUpdateBody = Type.Object(
  {
    wikiId: WikiId,
    expectedRevision: Revision,
    name: Type.Optional(Name),
    description: Type.Optional(Description)
  },
  {
    additionalProperties: false,
    description: 'Change the wiki name or description.'
  }
)

// Ingest operations (ADR 0151). A wiki session uses the operation-scoped tools.

const OperationId = Type.String({
  pattern: UUID_PATTERN_SOURCE,
  description: 'Wiki operation UUID.'
})
const Question = Type.String({
  minLength: 1,
  maxLength: WIKI_QUESTION_MAX,
  description: 'Question for the wiki librarian.'
})
const AnswerHash = Type.String({
  pattern: '^[a-f0-9]{64}$',
  description: 'SHA-256 of the exact answer text.'
})
const CitationSchema = Type.Object(
  {
    wikiId: WikiId,
    slug: Slug,
    hash: Type.String({
      pattern: '^[a-f0-9]{64}$',
      description: 'Page hash that the librarian read.'
    }),
    heading: Type.Optional(
      Type.String({
        maxLength: 200,
        description: 'Heading inside the cited page.'
      })
    )
  },
  { additionalProperties: false, description: 'One verified page citation.' }
)

export const WikiQueryBody = Type.Object(
  {
    requestId: RequestId,
    question: Question,
    wikiIds: Type.Optional(
      Type.Array(WikiId, {
        minItems: 1,
        maxItems: 100,
        uniqueItems: true,
        description: 'Wikis of the query. Omit for every active wiki.'
      })
    )
  },
  { additionalProperties: false, description: 'Start a wiki query.' }
)
export const WikiToolQueryBody = Type.Object(
  {
    requestId: RequestId,
    question: Question,
    wikiIds: Type.Optional(
      Type.Array(WikiId, {
        minItems: 1,
        maxItems: 100,
        uniqueItems: true,
        description: 'Wikis of the query. Omit for every active wiki.'
      })
    )
  },
  {
    additionalProperties: false,
    description: 'Ask the wiki librarian and return the operation immediately.'
  }
)
export const WikiToolIngestBody = Type.Object(
  {
    requestId: RequestId,
    note: Type.Optional(
      Type.Object(
        {
          storageId: Type.String({
            pattern: UUID_PATTERN_SOURCE,
            description:
              'Notes storage UUID from githuman://note/<storageId>/<noteId>.'
          }),
          noteId: Type.String({
            pattern: UUID_PATTERN_SOURCE,
            description: 'Note UUID from githuman://note/<storageId>/<noteId>.'
          })
        },
        { additionalProperties: false, description: 'Saved note to ingest.' }
      )
    ),
    title: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: WIKI_SOURCE_TITLE_MAX,
        description: 'Title of the composed source. Use it with markdown.'
      })
    ),
    markdown: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: WIKI_SOURCE_MARKDOWN_MAX,
        description:
          'Composed Markdown source: the facts of the chat, its files and images. The server saves it as a note.'
      })
    ),
    wikiIds: Type.Optional(
      Type.Array(WikiId, {
        minItems: 1,
        maxItems: 100,
        uniqueItems: true,
        description:
          'Target wikis. Omit to let the librarian propose targets; the user confirms them.'
      })
    )
  },
  {
    additionalProperties: false,
    description:
      'Start an ingest of one note or one composed Markdown source. Set note or title with markdown.'
  }
)
export const WikiToolLintBody = Type.Object(
  { requestId: RequestId, wikiId: WikiId },
  {
    additionalProperties: false,
    description: 'Start a full lint of one wiki.'
  }
)
export const WikiSubmitAnswerBody = Type.Object(
  {
    operationId: OperationId,
    body: Type.String({
      minLength: 1,
      maxLength: WIKI_ANSWER_MAX_BYTES,
      description:
        'Markdown answer in the language of the question, up to 240 KiB.'
    }),
    citations: Type.Array(CitationSchema, {
      maxItems: WIKI_MAX_CITATIONS,
      description: 'Pages that the librarian read for this answer.'
    })
  },
  { additionalProperties: false, description: 'Submit the query answer.' }
)
export const WikiSaveAnswerBody = Type.Object(
  {
    requestId: RequestId,
    wikiIds: Type.Array(WikiId, {
      minItems: 1,
      maxItems: 100,
      uniqueItems: true,
      description: 'Wikis that receive the saved answer.'
    })
  },
  { additionalProperties: false, description: 'Save an answer to wikis.' }
)
export const WikiCitationViewSchema = Type.Object(
  {
    wikiId: WikiId,
    slug: Slug,
    hash: Type.String({ description: 'Read page hash.' }),
    heading: Nullable(Type.String({ description: 'Heading inside the page.' }))
  },
  { description: 'Citation of a submitted answer.' }
)
export const WikiAnswerSchema = Type.Object(
  {
    text: Type.String({ description: 'Markdown answer body.' }),
    hash: AnswerHash,
    citations: Type.Array(WikiCitationViewSchema, {
      description: 'Verified citations of the answer.'
    }),
    expiresAt: Type.String({ description: 'Save deadline, ISO 8601.' })
  },
  { description: 'Completed query answer while it can still be saved.' }
)

export const WikiOperationTargetSchema = Type.Object(
  {
    wikiId: WikiId,
    wikiName: Type.String({
      description: 'Wiki name, or the id when removed.'
    }),
    state: LiteralUnion(
      [
        'pending',
        'running',
        'committed',
        'skipped',
        'failed',
        'cancelled',
        'recovery_required'
      ],
      { description: 'Outcome of this wiki.' }
    ),
    phase: Type.String({ description: 'Current step of this target.' }),
    sourceFile: Nullable(
      Type.String({ description: 'Snapshot file under raw/.' })
    ),
    receipt: Nullable(
      Type.Object(
        {
          sourceId: Type.String({ description: 'Committed source UUID.' }),
          sourceFile: Type.String({ description: 'Snapshot file.' }),
          pagesCreated: Type.Array(Type.String({ description: 'Page slug.' }), {
            description: 'Pages that the package created.'
          }),
          pagesUpdated: Type.Array(Type.String({ description: 'Page slug.' }), {
            description: 'Pages that the package changed.'
          }),
          backlinks: Type.Array(
            Type.Object(
              {
                slug: Type.String({ description: 'Linking page slug.' }),
                title: Type.String({ description: 'Linking page title.' })
              },
              { description: 'Page that links to a changed page.' }
            ),
            { description: 'Backlinks of the changed pages.' }
          ),
          imagesSkipped: Type.Integer({
            minimum: 0,
            description: 'Images omitted from the agent prompt.'
          }),
          logRotated: Type.Boolean({
            description: 'The server archived the old log.md.'
          })
        },
        { description: 'What the server published for this wiki.' }
      )
    ),
    error: Nullable(Type.String({ description: 'Target failure text.' })),
    updatedAt: Type.String({ description: 'Last target change, ISO 8601.' })
  },
  { description: 'One wiki of an ingest operation.' }
)

export const WikiOperationSchema = Type.Object(
  {
    id: OperationId,
    kind: LiteralUnion(['route', 'ingest', 'query', 'lint', 'save_answer'], {
      description: 'Operation kind. Stage 0152 adds query and save_answer.'
    }),
    state: LiteralUnion(
      [
        'awaiting_choice',
        'awaiting_targets',
        'queued',
        'running',
        'completed',
        'failed',
        'cancelled',
        'interrupted'
      ],
      { description: 'Lifecycle state of the operation.' }
    ),
    phase: Type.String({ description: 'Current step of the operation.' }),
    wikiIds: Type.Array(WikiId, { description: 'Target wikis.' }),
    question: Nullable(
      Type.String({ description: 'Question of a query operation.' })
    ),
    answer: Nullable(WikiAnswerSchema),
    answerExpired: Type.Boolean({
      description: 'The answer passed its save deadline.'
    }),
    currentWikiId: Nullable(WikiId),
    note: Nullable(
      Type.Object(
        {
          storageId: Type.String({ description: 'Notes storage UUID.' }),
          noteId: Type.String({ description: 'Note UUID.' }),
          path: Type.String({ description: 'Note path at freeze time.' })
        },
        { description: 'Frozen note of the operation.' }
      )
    ),
    presetId: Nullable(
      Type.String({ description: 'Chosen preset when no template is used.' })
    ),
    launch: Nullable(
      Type.Object(
        {
          templateId: Type.Optional(
            Type.String({
              description: 'Chosen template UUID. A chat launch has none.'
            })
          ),
          templateRevision: Type.Optional(
            Type.Integer({
              minimum: 1,
              description: 'Template revision that the server fixed.'
            })
          ),
          presetId: Type.String({ description: 'Agent preset.' }),
          modelId: Type.String({ description: 'Exact model.' }),
          level: Nullable(
            Type.String({ description: 'Reasoning level or null.' })
          )
        },
        { description: 'Frozen launch of the librarian.' }
      )
    ),
    sessionId: Nullable(
      Type.String({ description: 'Agent session of the librarian.' })
    ),
    requesterSessionId: Nullable(
      Type.String({
        description:
          'Chat session that started the operation. Null for a UI start.'
      })
    ),
    routeProposal: Nullable(
      Type.Object(
        {
          wikiIds: Type.Array(WikiId, {
            description: 'Wikis that the librarian proposes.'
          }),
          newWiki: Nullable(
            Type.Object(
              {
                name: Name,
                description: Description,
                language: WikiLanguageSchema
              },
              { description: 'New wiki that the librarian proposes.' }
            )
          ),
          reason: Type.String({ description: 'Why these targets.' })
        },
        { description: 'Targets proposed by the routing step.' }
      )
    ),
    targets: Type.Array(WikiOperationTargetSchema, {
      description: 'Per-wiki outcomes and receipts.'
    }),
    report: Nullable(Type.String({ description: 'Librarian report text.' })),
    error: Nullable(Type.String({ description: 'Operation failure text.' })),
    createdAt: Type.String({ description: 'Start time, ISO 8601.' }),
    startedAt: Nullable(Type.String({ description: 'Queue exit time.' })),
    finishedAt: Nullable(Type.String({ description: 'End time.' })),
    expiresAt: Nullable(
      Type.String({ description: 'Report expiry time, ISO 8601.' })
    )
  },
  { description: 'Ingest operation with target receipts.' }
)

export const WikiCheckOperationSchema = Type.Object(
  {
    id: OperationId,
    wikiId: WikiId,
    state: LiteralUnion(
      ['queued', 'running', 'completed', 'failed', 'interrupted'],
      { description: 'Lifecycle state of the check.' }
    ),
    check: Nullable(WikiCheckSchema),
    error: Nullable(Type.String({ description: 'Failure text.' })),
    createdAt: Type.String({ description: 'Start time, ISO 8601 UTC.' }),
    startedAt: Nullable(Type.String({ description: 'Queue exit time.' })),
    finishedAt: Nullable(Type.String({ description: 'End time.' }))
  },
  { description: 'Structure check operation. A check uses no librarian.' }
)

export const WikiCheckParams = Type.Object(
  {
    wikiId: WikiId,
    operationId: OperationId
  },
  { description: 'Path of a structure check operation.' }
)

export const WikiLintEditSchema = Type.Object(
  {
    kind: LiteralUnion(WIKI_LINT_EDIT_KINDS, {
      description: 'Edit kind. The UI translates it by code.'
    }),
    slug: Nullable(Type.String({ description: 'Page the edit concerns.' })),
    detail: Type.String({ description: 'Short machine-made description.' })
  },
  { description: 'One edit that the server recorded for a lint.' }
)
export const WikiLintReceiptSchema = Type.Object(
  {
    pagesUpdated: Type.Array(Type.String({ description: 'Page slug.' }), {
      description: 'Pages whose file the package wrote.'
    }),
    pagesDeleted: Type.Array(Type.String({ description: 'Page slug.' }), {
      description: 'Pages that a merge removed.'
    }),
    merged: Nullable(
      Type.Object(
        {
          from: Type.Array(Type.String({ description: 'Page slug.' }), {
            description: 'Pages that moved.'
          }),
          into: Type.String({ description: 'Page that stayed.' })
        },
        { description: 'The merge of the package.' }
      )
    ),
    rewrittenLinks: Type.Integer({
      minimum: 0,
      description: 'Link tokens retargeted by the merge.'
    }),
    edits: Type.Array(WikiLintEditSchema, {
      description: 'Edits that the package applies.'
    }),
    logRotated: Type.Boolean({ description: 'The log moved to an archive.' }),
    manifest: Type.String({
      description: 'Manifest after the publish. Empty before it.'
    })
  },
  { description: 'What one lint package changed.' }
)
export const WikiLintReportSchema = Type.Object(
  {
    wikiId: WikiId,
    kind: LiteralUnion(['structure', 'semantic'], {
      description: 'structure: a level 1 check. semantic: a full lint.'
    }),
    operationId: OperationId,
    createdAt: Type.String({ description: 'Report time, ISO 8601 UTC.' }),
    analysisStartedAt: Type.String({
      description: 'Start of the analysis, ISO 8601 UTC.'
    }),
    committed: Type.Boolean({ description: 'The lint changed the wiki.' }),
    stale: Type.Boolean({
      description: 'The wiki changed after the report was made.'
    }),
    preTotal: Type.Integer({
      minimum: 0,
      description: 'Findings before the lint.'
    }),
    postTotal: Type.Integer({
      minimum: 0,
      description: 'Findings that the final check still reports.'
    }),
    edits: Type.Array(WikiLintEditSchema, {
      description: 'Every edit that the server applied.'
    }),
    semanticStatus: LiteralUnion(['none', 'complete', 'incomplete'], {
      description:
        'none: no model part. incomplete: the model did not report. complete: the model reported.'
    }),
    semanticText: Nullable(
      Type.String({ description: 'Semantic observations of the librarian.' })
    )
  },
  { description: 'Last permanent lint report of a wiki.' }
)
export const WikiLintFindingsQuery = Type.Object(
  {
    phase: Type.Union([Type.Literal('pre'), Type.Literal('post')], {
      description: 'Findings before or after the lint.'
    }),
    offset: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Findings to skip.' })
    ),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 100,
        description: 'Findings per page. The default is 50.'
      })
    )
  },
  { description: 'Page of report findings.' }
)
export const WikiLintFindingsPageSchema = Type.Object(
  {
    phase: Type.Union([Type.Literal('pre'), Type.Literal('post')], {
      description: 'Requested phase.'
    }),
    total: Type.Integer({
      minimum: 0,
      description: 'All findings of the phase.'
    }),
    offset: Type.Integer({ minimum: 0, description: 'Findings skipped.' }),
    nextOffset: Nullable(
      Type.Integer({ minimum: 0, description: 'Offset of the next page.' })
    ),
    findings: Type.Array(WikiFindingSchema, {
      description: 'Findings of this page.'
    })
  },
  { description: 'Page of lint report findings.' }
)
export const StartWikiCheckBody = Type.Object(
  { requestId: RequestId },
  {
    additionalProperties: false,
    description: 'Start of a structure check. A repeated requestId is a replay.'
  }
)

export const WikiOperationsSchema = Type.Object(
  {
    operations: Type.Array(WikiOperationSchema, {
      description: 'Operations, newest first.'
    })
  },
  { description: 'Wiki operation list.' }
)

export const WikiLaunchChoiceSchema = Type.Union(
  [
    Type.Object(
      {
        presetId: Type.String({
          minLength: 1,
          maxLength: 128,
          description: 'Agent preset from GET /api/agent/presets.'
        })
      },
      { additionalProperties: false, description: 'Start this preset.' }
    ),
    Type.Object(
      {
        templateId: Type.String({
          pattern: UUID_PATTERN_SOURCE,
          description: 'Launch template UUID.'
        }),
        templateRevision: Type.Integer({
          minimum: 1,
          description: 'Template revision that the user saw.'
        })
      },
      { additionalProperties: false, description: 'Start this template.' }
    )
  ],
  { description: 'Agent choice of an operation.' }
)

export const StartWikiLintBody = Type.Object(
  {
    requestId: RequestId,
    wikiId: WikiId,
    launch: Type.Optional(WikiLaunchChoiceSchema)
  },
  {
    additionalProperties: false,
    description:
      'Start a full lint of one wiki. A repeated requestId is a replay.'
  }
)

export const ScanWikiIngestBody = Type.Object(
  {
    storageId: Type.String({
      pattern: UUID_PATTERN_SOURCE,
      description: 'Notes storage UUID.'
    }),
    folder: Type.String({
      description: 'Relative folder path. An empty path selects the notes root.'
    }),
    wikiId: WikiId
  },
  { additionalProperties: false, description: 'Scan saved notes for one wiki.' }
)
export const WikiIngestScanSchema = Type.Object(
  {
    total: Type.Integer({
      minimum: 0,
      description: 'Present notes in this folder and its descendants.'
    }),
    ingested: Type.Integer({
      minimum: 0,
      description: 'Notes with a published source in this wiki.'
    }),
    candidates: Type.Array(
      Type.Object(
        {
          noteId: Type.String({
            pattern: UUID_PATTERN_SOURCE,
            description: 'Stable note UUID.'
          }),
          path: Type.String({ description: 'Current relative note path.' })
        },
        { description: 'Saved note without a published source.' }
      ),
      { description: 'Candidates in path order, at most the scan limit.' }
    ),
    truncated: Type.Boolean({
      description:
        'More candidates exist than the scan limit. A later scan returns the rest after they are published.'
    })
  },
  { description: 'Recursive folder scan results.' }
)

export const StartWikiIngestBody = Type.Object(
  {
    requestId: RequestId,
    kind: Type.Literal('ingest', { description: 'Only ingest is available.' }),
    deduplication: Type.Optional(
      LiteralUnion(['content', 'note'] as const, {
        description:
          'Skip a published content version (default) or any published version of the note.'
      })
    ),
    note: Type.Object(
      {
        storageId: Type.String({
          pattern: UUID_PATTERN_SOURCE,
          description: 'Notes storage UUID.'
        }),
        noteId: Type.String({
          pattern: UUID_PATTERN_SOURCE,
          description: 'Note UUID.'
        })
      },
      { additionalProperties: false, description: 'Saved note to ingest.' }
    ),
    wikiIds: Type.Optional(
      Type.Array(WikiId, {
        minItems: 1,
        maxItems: 100,
        uniqueItems: true,
        description: 'Target wikis. Omit with auto=true.'
      })
    ),
    auto: Type.Optional(
      Type.Boolean({
        description: 'Ask the librarian to choose targets.'
      })
    ),
    launch: Type.Optional(WikiLaunchChoiceSchema)
  },
  {
    additionalProperties: false,
    if: {
      properties: {
        deduplication: {
          const: 'note',
          description: 'Note-level deduplication selects this rule.'
        }
      },
      required: ['deduplication']
    },
    // oxlint-disable-next-line unicorn/no-thenable -- JSON Schema requires this keyword for conditional validation.
    then: {
      required: ['wikiIds', 'launch'],
      properties: {
        wikiIds: {
          type: 'array',
          maxItems: 1,
          description:
            'Exactly one wiki is required for note-level deduplication.'
        },
        auto: {
          const: false,
          description: 'Note-level deduplication does not use auto mode.'
        },
        launch: { description: 'The launch choice is required.' }
      }
    },
    description: 'Start an ingest of one saved note.'
  }
)

export const WikiOperationParams = Type.Object(
  { id: OperationId },
  { additionalProperties: false, description: 'Operation path parameters.' }
)
export const WikiOperationChoiceBody = Type.Object(
  {
    choice: Nullable(WikiLaunchChoiceSchema)
  },
  {
    additionalProperties: false,
    description: 'Choose a librarian, or cancel with null.'
  }
)
export const WikiOperationTargetsBody = Type.Object(
  {
    wikiIds: Type.Array(WikiId, {
      minItems: 1,
      maxItems: 100,
      uniqueItems: true,
      description: 'Confirmed target wikis.'
    }),
    newWiki: Type.Optional(
      Type.Object(
        {
          requestId: RequestId,
          name: Name,
          description: Type.Optional(Description),
          language: WikiLanguageSchema
        },
        { additionalProperties: false, description: 'Create a new target.' }
      )
    )
  },
  { additionalProperties: false, description: 'Confirm the ingest targets.' }
)
export const WikiOperationsQuery = Type.Object(
  {
    active: Type.Optional(
      Type.Boolean({ description: 'Only operations that are not finished.' })
    )
  },
  { additionalProperties: false, description: 'Operation list filter.' }
)
export const WikiTranscriptSchema = Type.Object(
  {
    entries: Type.Array(
      Type.Object(
        {
          at: Type.String({ description: 'Time, ISO 8601.' }),
          kind: Type.String({ description: 'Event kind.' }),
          text: Type.String({ description: 'Read-only event text.' })
        },
        { description: 'One transcript entry.' }
      ),
      { description: 'Bounded read-only history.' }
    )
  },
  { description: 'Librarian progress history.' }
)

export const WikiToolReadSourceBody = Type.Object(
  {
    operationId: OperationId,
    offset: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Byte offset of this chunk.' })
    ),
    length: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 65536,
        description: 'Requested chunk size; the server may return less.'
      })
    )
  },
  { additionalProperties: false, description: 'Read the staged note source.' }
)
export const WikiToolProposeTargetsBody = Type.Object(
  {
    operationId: OperationId,
    wikiIds: Type.Array(WikiId, {
      minItems: 1,
      maxItems: 100,
      uniqueItems: true,
      description: 'Existing wikis that the note belongs to.'
    }),
    newWiki: Type.Optional(
      Type.Object(
        {
          name: Name,
          description: Type.Optional(Description),
          language: WikiLanguageSchema
        },
        { additionalProperties: false, description: 'Suggested new wiki.' }
      )
    ),
    reason: Type.String({
      maxLength: 2000,
      description: 'Why these targets fit the note.'
    })
  },
  { additionalProperties: false, description: 'Propose ingest targets.' }
)
export const WikiToolPutPageBody = Type.Object(
  {
    operationId: OperationId,
    wikiId: WikiId,
    slug: Slug,
    title: Name,
    type: WikiPageTypeSchema,
    tags: Type.Array(Type.String({ maxLength: 100 }), {
      maxItems: 50,
      description: 'Page tags.'
    }),
    sources: Type.Array(Type.String({ maxLength: 300 }), {
      maxItems: 100,
      description: 'Raw snapshot reference or source page slugs.'
    }),
    body: Type.String({
      maxLength: 1024 * 1024,
      description: 'Markdown body without frontmatter.'
    }),
    baseHash: Type.Optional(
      Type.String({
        maxLength: 64,
        description: 'Hash of the page that the update replaces.'
      })
    )
  },
  { additionalProperties: false, description: 'Add or replace a page draft.' }
)
const WikiStructuralEditSchema = Type.Union(
  [
    Type.Object(
      {
        kind: Type.Literal('replace_link', {
          description: 'Retarget one broken wiki link.'
        }),
        start: Type.Integer({
          minimum: 0,
          description: 'Start of the [[...]] token in the page body (UTF-16).'
        }),
        end: Type.Integer({
          minimum: 1,
          description: 'End of the token, exclusive.'
        }),
        expected: Type.String({
          maxLength: 500,
          description: 'Exact old token. A mismatch rejects the edit.'
        }),
        replacement: Type.String({
          maxLength: 500,
          description:
            'New token. Only its target differs; label and heading stay.'
        })
      },
      { additionalProperties: false, description: 'Retarget a broken link.' }
    ),
    Type.Object(
      {
        kind: Type.Literal('add_see_also', {
          description: 'Add links to the See Also section.'
        }),
        targets: Type.Array(Slug, {
          minItems: 1,
          maxItems: WIKI_SEE_ALSO_MAX_TARGETS,
          description: 'Existing pages that the page does not link to yet.'
        })
      },
      { additionalProperties: false, description: 'Add See Also links.' }
    )
  ],
  { description: 'One structural edit.' }
)
export const WikiToolEditPageBody = Type.Object(
  {
    operationId: OperationId,
    wikiId: WikiId,
    slug: Slug,
    baseHash: Type.String({
      minLength: 64,
      maxLength: 64,
      description: 'Hash of the page that wiki.lint_findings or get_page gave.'
    }),
    edits: Type.Array(WikiStructuralEditSchema, {
      minItems: 1,
      maxItems: 50,
      description:
        'Edits of one page. Link ranges refer to the page body as read; the server applies them from the end.'
    })
  },
  {
    additionalProperties: false,
    description:
      'Stage structural edits of one existing page. Prose, new pages and other fields cannot change.'
  }
)
const WikiPageRefSchema = Type.Object(
  {
    slug: Slug,
    baseHash: Type.String({
      minLength: 64,
      maxLength: 64,
      description: 'Hash of the page as read.'
    })
  },
  { additionalProperties: false, description: 'Page and the hash read.' }
)
export const WikiToolMergePagesBody = Type.Object(
  {
    operationId: OperationId,
    wikiId: WikiId,
    target: WikiPageRefSchema,
    from: Type.Array(WikiPageRefSchema, {
      minItems: 1,
      maxItems: WIKI_MERGE_MAX_SOURCES,
      description: 'Merge candidates that move into the target.'
    })
  },
  {
    additionalProperties: false,
    description:
      'Stage the merge of small candidate pages into one page. The server keeps every block and rewrites incoming links; deletion happens at commit.'
  }
)
export const WikiToolLintFindingsBody = Type.Object(
  {
    operationId: OperationId,
    wikiId: WikiId,
    offset: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Findings to skip.' })
    ),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 100,
        description: 'Findings per page. The default is 50.'
      })
    )
  },
  {
    additionalProperties: false,
    description: 'Read structure findings of the wiki under check.'
  }
)
export const WikiToolCommitBody = Type.Object(
  {
    operationId: OperationId,
    wikiId: WikiId
  },
  {
    additionalProperties: false,
    description: 'Publish the drafts of this wiki and operation.'
  }
)
export const WikiToolSubmitReportBody = Type.Object(
  {
    operationId: OperationId,
    report: Type.String({
      maxLength: 16000,
      description: 'Concise report of the ingest.'
    })
  },
  { additionalProperties: false, description: 'Attach the librarian report.' }
)

export const WikiGraphNodeSchema = Type.Object(
  {
    slug: Type.String({ description: 'Stable page slug within this wiki.' }),
    title: Type.String({ description: 'Page title.' }),
    kind: LiteralUnion(WIKI_GRAPH_NODE_KINDS, {
      description: 'Article kind or the system index page.'
    })
  },
  { description: 'One wiki graph node without page content.' }
)

export const WikiGraphSchema = Type.Object(
  {
    wikiId: Type.String({ description: 'Stable wiki identifier.' }),
    nodes: Type.Array(WikiGraphNodeSchema, {
      description: 'Graph nodes sorted by slug.'
    }),
    links: Type.Array(
      Type.Tuple(
        [
          Type.Integer({ minimum: 0, description: 'Source index in nodes.' }),
          Type.Integer({ minimum: 0, description: 'Target index in nodes.' })
        ],
        { description: 'One directed graph link, source first.' }
      ),
      {
        description:
          'Unique directed links sorted by source and target indices.'
      }
    )
  },
  { description: 'Compact graph data for one wiki.' }
)

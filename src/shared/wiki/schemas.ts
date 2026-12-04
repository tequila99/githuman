import { Type } from '@sinclair/typebox'
import { Nullable, LiteralUnion } from '../utils/schemas.ts'
import { UUID_PATTERN_SOURCE } from '../utils/is-uuid.ts'
import {
  WIKI_DESCRIPTION_MAX,
  WIKI_FINDING_CODES,
  WIKI_INSTRUCTIONS_MAX,
  WIKI_LANGUAGES,
  WIKI_LIST_LIMIT_MAX,
  WIKI_NAME_MAX,
  WIKI_NEW_PAGE_LIMIT_MAX,
  WIKI_PAGE_TYPES,
  WIKI_SEARCH_QUERY_MAX,
  WIKI_SLUG_MAX,
  WIKI_SLUG_PATTERN,
  WIKI_SNAPSHOT_FILE_PATTERN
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

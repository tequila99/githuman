import { Type } from '@sinclair/typebox'
import { UUID_PATTERN_SOURCE } from '../utils/is-uuid.ts'
import { Nullable } from '../utils/schemas.ts'
import { NOTE_ASSET_ID_PATTERN } from './asset-formats.ts'
import { MAX_NOTE_BYTES, NOTES_BATCH_LIMIT } from './constants.ts'

// Relative paths are resolved within the configured notes root.
const Path = Type.String({
  minLength: 1,
  maxLength: 1024,
  description: 'Path relative to the notes root.'
})
const Id = Type.String({
  format: 'uuid',
  pattern: UUID_PATTERN_SOURCE,
  description: 'Stable note or storage UUID.'
})
export const DeleteNoteFolderBody = Type.Object(
  {
    path: Path,
    storageId: Id,
    confirmedRevision: Type.Optional(
      Type.String({ description: 'Folder snapshot confirmed by the user.' })
    )
  },
  {
    additionalProperties: false,
    description: 'Delete a folder after confirming its current contents.'
  }
)
export const DeleteNoteFolderResultSchema = Type.Object(
  {
    status: Type.Union(
      [Type.Literal('deleted'), Type.Literal('confirmation-required')],
      { description: 'Whether the folder was deleted.' }
    ),
    count: Type.Integer({
      minimum: 0,
      description: 'Number of present notes in the folder.'
    }),
    revision: Type.String({
      description: 'Snapshot of the folder and its contents.'
    })
  },
  { description: 'Folder deletion result or contents requiring confirmation.' }
)
export const NotePresenceSchema = Type.Union(
  [Type.Literal('present'), Type.Literal('missing'), Type.Literal('deleted')],
  { description: 'Whether the file is available.' }
)
export const NoteRecordSchema = Type.Object(
  {
    id: Id,
    path: Path,
    presence: NotePresenceSchema,
    version: Type.String({ description: 'Last indexed content version.' }),
    createdAt: Type.String({
      description: 'Creation or first registration time.'
    }),
    updatedAt: Type.String({
      description: 'Last observed content change time.'
    })
  },
  { description: 'Persistent identity of a note, including absent files.' }
)
export const NoteIssueSchema = Type.Object(
  {
    id: Type.String({ description: 'Diagnostic identifier.' }),
    kind: Type.Union(
      [
        Type.Literal('identity'),
        Type.Literal('rewrite'),
        Type.Literal('metadata')
      ],
      { description: 'Diagnostic category.' }
    ),
    message: Type.String({ description: 'Actionable diagnostic.' }),
    noteId: Nullable(Id),
    candidateId: Nullable(Id)
  },
  { description: 'Identity or file update requiring attention.' }
)
export const NoteMutationSchema = Type.Object(
  {
    operationId: Id,
    complete: Type.Boolean({
      description: 'Whether all relative links were updated.'
    })
  },
  { description: 'Result of a recoverable file operation.' }
)
export const NoteIdQuery = Type.Object(
  { id: Id, storageId: Id },
  { description: 'A note within a specific storage.' }
)
export const NoteResolveBody = Type.Object(
  {
    sourceId: Id,
    storageId: Id,
    text: Type.String({
      maxLength: MAX_NOTE_BYTES,
      description: 'Current source, including an unsaved draft.'
    }),
    href: Type.String({ description: 'Clicked internal address.' }),
    occurrence: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: 'Ordinal among identical displayed addresses.'
      })
    )
  },
  { description: 'Resolve a note link without losing its identity.' }
)
export const ResolveIdentityBody = Type.Object(
  {
    issueId: Type.String({ description: 'Pending identity diagnostic ID.' }),
    candidateId: Type.Optional(Id),
    restore: Type.Boolean({
      description: 'Whether the candidate is the previous note.'
    })
  },
  { description: 'Confirm a restored or moved file, or keep it as a new note.' }
)
export const NoteGraphSchema = Type.Object(
  {
    storageId: Id,
    nodes: Type.Array(NoteRecordSchema, {
      description: 'Notes and absent targets.'
    }),
    edges: Type.Array(
      Type.Object(
        { sourceId: Id, targetId: Id },
        { description: 'A directed note relationship.' }
      ),
      { description: 'Resolved relationships, including absent targets.' }
    )
  },
  { description: 'Portable graph data without a visualization.' }
)
export const NoteResolutionSchema = Type.Object(
  { id: Id, anchor: Type.String({ description: 'Decoded heading fragment.' }) },
  { description: 'Resolved target identity.' }
)
export const NoteDescriptorSchema = Type.Object(
  {
    note: NoteRecordSchema,
    backlinks: Type.Array(NoteRecordSchema, {
      description: 'Present notes linking to this identity.'
    })
  },
  { description: 'A note identity and its backlinks.' }
)

export const NoteQuery = Type.Object(
  { path: Path },
  { description: 'Relative path within notes storage.' }
)
export const NoteSchema = Type.Object(
  {
    id: Type.Optional(Id),
    storageId: Type.Optional(Id),
    path: Path,
    text: Type.String({ description: 'Full Markdown including frontmatter.' }),
    version: Type.String({
      description: 'Opaque content version for conditional writes.'
    })
  },
  { description: 'A note and its disk version.' }
)
export const NoteEntrySchema = Type.Object(
  {
    path: Path,
    id: Type.Optional(Id),
    presence: Type.Optional(NotePresenceSchema),
    folder: Type.Boolean({ description: 'Whether this entry is a directory.' }),
    tags: Type.Array(Type.String(), {
      description: 'Tags from YAML frontmatter.'
    }),
    error: Nullable(
      Type.String({ description: 'Metadata or file read error, if present.' })
    )
  },
  { description: 'Entry in the notes tree.' }
)
export const NotesIndexSchema = Type.Object(
  {
    entries: Type.Array(NoteEntrySchema, { description: 'Notes and folders.' }),
    storageId: Type.Optional(Id),
    revision: Type.Optional(
      Type.String({
        description: 'Opaque catalog and filesystem revision for mutations.'
      })
    ),
    issues: Type.Optional(
      Type.Array(NoteIssueSchema, {
        description: 'Pending identity or rewrite diagnostics.'
      })
    ),
    storage: Type.String({ description: 'Configured notes directory.' }),
    warning: Nullable(
      Type.String({ description: 'Storage visibility warning, if present.' })
    )
  },
  { description: 'Project notes index.' }
)
export const CreateNoteBody = Type.Object(
  {
    path: Path,
    text: Type.String({
      maxLength: MAX_NOTE_BYTES,
      description: 'Initial Markdown text.'
    })
  },
  { description: 'New note contents and relative path.' }
)
export const SaveNoteBody = Type.Object(
  {
    id: Type.Optional(Id),
    storageId: Type.Optional(Id),
    path: Path,
    text: Type.String({
      maxLength: MAX_NOTE_BYTES,
      description: 'New Markdown text.'
    }),
    version: Type.String({ description: 'Expected current version.' })
  },
  { description: 'Note update guarded by its current version.' }
)
export const RenameNoteBody = Type.Object(
  {
    path: Path,
    id: Type.Optional(Id),
    revision: Type.Optional(
      Type.String({ description: 'Expected catalog revision.' })
    ),
    target: Type.Optional(Path),
    existingParent: Type.Optional(
      Type.Boolean({ description: 'Require the destination parent to exist.' })
    ),
    name: Type.String({
      minLength: 1,
      maxLength: 255,
      description: 'New entry name without parent directories.'
    }),
    folder: Type.Boolean({ description: 'Whether the entry is a directory.' })
  },
  { description: 'Rename a note or directory within its current parent.' }
)

export const NotesBatchItemSchema = Type.Object(
  {
    path: Path,
    folder: Type.Boolean({
      description: 'Whether the entry is a directory.'
    }),
    id: Type.Optional(Id)
  },
  { description: 'One entry of a group operation.' }
)
export const NotesConflictReasonSchema = Type.Union(
  [
    Type.Literal('missing'),
    Type.Literal('exists'),
    Type.Literal('invalid'),
    Type.Literal('changed'),
    Type.Literal('busy')
  ],
  { description: 'Why one entry blocks the group operation.' }
)
export const NotesBatchConflictSchema = Type.Object(
  {
    path: Path,
    reason: NotesConflictReasonSchema
  },
  { description: 'One entry that blocked a group operation.' }
)
const NotesBatchConflicts = Type.Array(NotesBatchConflictSchema, {
  description: 'Entries that blocked the operation. Present only on conflict.'
})
export const NotesMoveBody = Type.Object(
  {
    storageId: Id,
    revision: Type.Optional(
      Type.String({ description: 'Expected catalog revision.' })
    ),
    target: Type.String({
      maxLength: 1024,
      description:
        'Existing destination folder, or an empty string for the notes root.'
    }),
    items: Type.Array(NotesBatchItemSchema, {
      minItems: 1,
      maxItems: NOTES_BATCH_LIMIT,
      description: 'Entries of one folder to move.'
    })
  },
  {
    additionalProperties: false,
    description: 'Move several entries of one folder into an existing folder.'
  }
)
export const NotesMoveResultSchema = Type.Object(
  {
    status: Type.Union([Type.Literal('applied'), Type.Literal('conflict')], {
      description: 'Whether the group moved.'
    }),
    operationId: Type.Optional(Id),
    complete: Type.Optional(
      Type.Boolean({
        description: 'Whether all relative links were updated.'
      })
    ),
    conflicts: Type.Optional(NotesBatchConflicts)
  },
  { description: 'Result of a group move.' }
)
export const NotesDeleteItemsBody = Type.Object(
  {
    storageId: Id,
    items: Type.Array(NotesBatchItemSchema, {
      minItems: 1,
      maxItems: NOTES_BATCH_LIMIT,
      description: 'Entries of one folder to delete.'
    }),
    confirmedRevision: Type.Optional(
      Type.String({
        description: 'Snapshot of the folders confirmed by the user.'
      })
    )
  },
  {
    additionalProperties: false,
    description: 'Hide notes and archive folders after confirmation.'
  }
)
export const NotesDeleteItemsResultSchema = Type.Object(
  {
    status: Type.Union(
      [
        Type.Literal('deleted'),
        Type.Literal('confirmation-required'),
        Type.Literal('conflict')
      ],
      { description: 'Whether the group was deleted.' }
    ),
    count: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: 'Present notes inside the deleted folders.'
      })
    ),
    revision: Type.Optional(
      Type.String({
        description: 'Snapshot of the folders and their contents.'
      })
    ),
    conflicts: Type.Optional(NotesBatchConflicts)
  },
  { description: 'Result of a group delete.' }
)

export const CreateFolderBody = Type.Object(
  { path: Path },
  { description: 'New notes folder.' }
)

export const UploadNoteAssetBody = Type.Object(
  {
    file: Type.Any({
      isFile: true,
      description: 'Raster image file, at most 10 MB.'
    })
  },
  {
    additionalProperties: false,
    description: 'Multipart image attachment upload.'
  }
)
export const NoteAssetSchema = Type.Object(
  {
    url: Type.String({
      description: 'Origin-relative permanent attachment URL.'
    })
  },
  { description: 'Stored note attachment.' }
)
export const NoteAssetParams = Type.Object(
  {
    id: Type.String({
      pattern: NOTE_ASSET_ID_PATTERN,
      description: 'Content hash and attachment extension.'
    })
  },
  { description: 'Stored attachment identifier.' }
)

export const NoteAssetContentSchema = Type.String({
  description: 'Image or PDF attachment bytes.',
  format: 'binary'
})

// External resources use bounded URLs and a fixed format class.
const ExternalAssetUrl = Type.String({
  minLength: 1,
  maxLength: 8192,
  description: 'Public HTTP or HTTPS resource URL.'
})
const ExternalAssetKind = Type.Union(
  [Type.Literal('image'), Type.Literal('pdf')],
  { description: 'Expected attachment class.' }
)
export const InspectExternalAssetBody = Type.Object(
  { url: ExternalAssetUrl },
  {
    additionalProperties: false,
    description: 'Inspect a remote attachment without downloading its body.'
  }
)
export const PreviewExternalAssetBody = Type.Object(
  { url: ExternalAssetUrl },
  {
    additionalProperties: false,
    description: 'Read a bounded remote image preview.'
  }
)
export const ExternalAssetInspectionSchema = Type.Object(
  {
    size: Nullable(
      Type.Integer({
        minimum: 0,
        description: 'Size reported by the source, or null when unknown.'
      })
    )
  },
  { description: 'Optional remote size information.' }
)
export const ImportExternalAssetBody = Type.Object(
  {
    url: ExternalAssetUrl,
    kind: ExternalAssetKind,
    allowLargePdf: Type.Boolean({
      description: 'User confirmed this PDF may exceed 50 MB.'
    }),
    remainingBytes: Type.Integer({
      minimum: 1,
      maximum: 200000000,
      description: 'Remaining useful bytes in the current operation.'
    })
  },
  {
    additionalProperties: false,
    description: 'Import one selected external attachment.'
  }
)
export const ExternalAssetResultSchema = Type.Union(
  [
    Type.Object(
      {
        status: Type.Literal('stored', {
          description: 'Resource stored successfully.'
        }),
        url: Type.String({ description: 'Permanent internal attachment URL.' }),
        bytes: Type.Integer({ description: 'Actual stored byte count.' }),
        format: Type.String({ description: 'Detected storage extension.' })
      },
      { description: 'Successful attachment import.' }
    ),
    Type.Object(
      {
        status: Type.Literal('confirmation-required', {
          description: 'User must confirm a large PDF.'
        }),
        size: Nullable(
          Type.Integer({ description: 'Advertised size, or null.' })
        )
      },
      { description: 'Import paused for a large PDF confirmation.' }
    ),
    Type.Object(
      {
        status: Type.Literal('rejected', {
          description: 'Resource exceeded a limit.'
        }),
        reason: Type.Union(
          [Type.Literal('operation-limit'), Type.Literal('file-too-large')],
          { description: 'The limit that prevented this download.' }
        )
      },
      { description: 'Import rejected without storing a file.' }
    )
  ],
  { description: 'Outcome of importing one external attachment.' }
)

export const NotesWriterLockSchema = Type.Object(
  {
    path: Type.String({
      description: 'Absolute path of the empty notes writer lock.'
    }),
    version: Type.String({
      minLength: 64,
      maxLength: 64,
      pattern: '^[a-f0-9]{64}$',
      description: 'Snapshot of the exact empty lock file being confirmed.'
    })
  },
  { description: 'Empty notes writer lock requiring user confirmation.' }
)
export const RecoverNotesWriterLockBody = Type.Object(
  {
    version: NotesWriterLockSchema.properties.version,
    confirmed: Type.Literal(true, {
      description: 'Explicit user confirmation to remove this empty lock.'
    })
  },
  {
    description:
      'Confirm recovery of the previously inspected empty notes writer lock.'
  }
)

import { UiActionContextItem } from '../a2ui/schemas.ts'
import { Type } from '@sinclair/typebox'
import {
  CHAT_NAME_MAX_LENGTH,
  MAX_ATTACHMENT_BYTES,
  MAX_FILE_SEARCH_LIMIT
} from './constants.ts'
import { DiffSourceNameSchema } from '../diff/schemas.ts'
import { Nullable } from '../utils/schemas.ts'
import { templateChoiceFields } from '../agent-templates/schemas.ts'

export const SessionParams = Type.Object({
  id: Type.String({ description: 'Chat session id.' })
})
export const PermissionParams = Type.Object({
  id: Type.String({ description: 'Chat session id.' }),
  requestId: Type.String({ description: 'Pending permission request id.' })
})
export const CreateSessionBody = Type.Object(
  {
    presetId: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          'Preset from GET /api/agent/presets. Give it or templateId, not both.'
      })
    ),
    ...templateChoiceFields,
    name: Type.Optional(
      Type.String({
        maxLength: CHAT_NAME_MAX_LENGTH,
        description: 'Chat name. Omitted: the server makes a unique one.'
      })
    ),
    reviewId: Type.Optional(
      Type.String({ description: 'Review that the chat belongs to.' })
    )
  },
  {
    description:
      'A new chat session. Give a presetId, or a templateId with its templateRevision.'
  }
)
export const RenameSessionBody = Type.Object(
  {
    name: Type.String({
      minLength: 1,
      maxLength: CHAT_NAME_MAX_LENGTH,
      description:
        'New chat name. Must not be blank. A taken name gets a " (n)" suffix.'
    })
  },
  { additionalProperties: false, description: 'A new name of a chat.' }
)
export const AutoApproveBody = Type.Object(
  {
    enabled: Type.Boolean({
      description: 'The server answers permission requests itself.'
    })
  },
  { description: 'Auto-approve switch of one session.' }
)
export const FileSearchQuery = Type.Object({
  q: Type.Optional(
    Type.String({
      maxLength: 200,
      description: 'Fuzzy text to find in paths. Empty lists files first.'
    })
  ),
  limit: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: MAX_FILE_SEARCH_LIMIT,
      description: 'Maximum number of paths.'
    })
  )
})
export const ContextItem = Type.Union(
  [
    UiActionContextItem,
    Type.Object(
      {
        kind: Type.Literal('artifact', {
          description: 'An immutable artifact with current metadata.'
        }),
        storeId: Type.String({
          minLength: 1,
          description: 'Artifact store identity.'
        }),
        artifactId: Type.String({
          minLength: 1,
          description: 'Stable artifact UUID.'
        }),
        name: Type.String({
          minLength: 1,
          description: 'Display title when attached.'
        })
      },
      {
        additionalProperties: false,
        description: 'Artifact context resolved by the server before sending.'
      }
    ),
    Type.Object(
      {
        kind: Type.Literal('task', {
          description: 'A task with its description and linked artifacts.'
        }),
        storeId: Type.String({
          minLength: 1,
          description: 'Artifact store identity.'
        }),
        taskId: Type.String({ minLength: 1, description: 'Stable task UUID.' }),
        name: Type.String({
          minLength: 1,
          description: 'Display title when attached.'
        })
      },
      {
        additionalProperties: false,
        description: 'Task context resolved by the server before sending.'
      }
    ),
    Type.Object(
      {
        kind: Type.Literal('note', { description: 'A project note.' }),
        noteId: Type.String({ minLength: 1, description: 'Stable note UUID.' }),
        storageId: Type.String({
          minLength: 1,
          description: 'Notes storage identity.'
        }),
        name: Type.String({
          minLength: 1,
          description: 'Display name when attached.'
        })
      },
      {
        description:
          'The current Markdown of a note, including YAML properties.'
      }
    ),
    Type.Object(
      {
        kind: Type.Literal('diff', { description: 'Live working-tree diff.' }),
        source: DiffSourceNameSchema,
        path: Type.Optional(
          Type.String({
            minLength: 1,
            description: 'One file of the diff. Omitted: the whole diff.'
          })
        )
      },
      { description: 'The live diff of one side.' }
    ),
    Type.Object(
      {
        kind: Type.Literal('file', { description: 'A repository file.' }),
        path: Type.String({
          minLength: 1,
          description: 'Repository-relative path. The agent reads the file.'
        })
      },
      { description: 'A link to a repository file.' }
    ),
    Type.Object(
      {
        kind: Type.Literal('directory', {
          description: 'A repository directory.'
        }),
        path: Type.String({
          minLength: 1,
          description:
            'Repository-relative path without a trailing slash. The agent reads the directory.'
        })
      },
      { description: 'A link to a repository directory.' }
    ),
    Type.Object(
      {
        kind: Type.Literal('review', { description: 'A review.' }),
        reviewId: Type.String({ description: 'Review id.' })
      },
      { description: 'A review as markdown with its comments.' }
    ),
    Type.Object(
      {
        kind: Type.Literal('attachment', {
          description: 'A file from the user.'
        }),
        name: Type.String({
          minLength: 1,
          maxLength: 255,
          description: 'File name.'
        }),
        mimeType: Type.String({ maxLength: 255, description: 'MIME type.' }),
        data: Type.String({
          maxLength: Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4,
          description: 'File content in base64.'
        })
      },
      { description: 'An uploaded file or a pasted image.' }
    )
  ],
  { description: 'Context of a prompt (docs/agent-context-uris.md).' }
)
export const PromptBody = Type.Object(
  {
    text: Type.String({ minLength: 1, description: 'Message to the agent.' }),
    context: Type.Optional(
      Type.Array(ContextItem, {
        maxItems: 20,
        description: 'Context items that go with the message.'
      })
    )
  },
  { description: 'A user message.' }
)
export const PermissionBody = Type.Object(
  {
    optionId: Type.Optional(
      Type.String({
        description:
          'Option from the permission request. Omitted: the request is cancelled.'
      })
    )
  },
  { description: 'Answer to a permission request.' }
)
export const ConfigBody = Type.Object(
  {
    configId: Type.String({
      minLength: 1,
      description: 'Setting id from the config event.'
    }),
    // No schema type on purpose: a Union/anyOf makes Fastify's Ajv coerce `true`
    // into the string "true", and a `type` array trips Ajv's strictTypes. The
    // session checks the value against the option the agent actually offered.
    value: Type.Unsafe<string | boolean>({
      description: 'A select value (string) or a boolean.'
    })
  },
  { description: 'A new value of an agent setting.' }
)

export const AgentTurnUsageSchema = Type.Object(
  {
    totalTokens: Type.Integer({
      minimum: 0,
      description: 'Total reported by the agent; never summed from the parts.'
    }),
    inputTokens: Type.Integer({
      minimum: 0,
      description: 'Input tokens outside the cache.'
    }),
    outputTokens: Type.Integer({
      minimum: 0,
      description: 'Output tokens.'
    }),
    thoughtTokens: Type.Optional(
      Type.Integer({
        minimum: 0,
        description:
          'Reasoning tokens; some agents already count them as output.'
      })
    ),
    cachedReadTokens: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Tokens read from the cache.' })
    ),
    cachedWriteTokens: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Tokens written to the cache.' })
    )
  },
  { description: 'Billing counters reported by the agent.' }
)
export const AgentPresetInfoSchema = Type.Object(
  {
    id: Type.String({ description: 'Preset id.' }),
    title: Type.String({ description: 'Name in the UI.' }),
    available: Type.Boolean({
      description:
        'The launcher binary is in PATH. Says nothing about login or auth.'
    }),
    autoApprovesEdits: Type.Boolean({
      description: 'The agent applies edits without permission requests.'
    })
  },
  { description: 'An ACP agent that can start a chat.' }
)

export const AgentSessionStatusSchema = Type.Union(
  [
    Type.Literal('starting'),
    Type.Literal('ready'),
    Type.Literal('busy'),
    Type.Literal('closed')
  ],
  { description: 'Session state.' }
)

export const AgentSessionKindSchema = Type.Union(
  [Type.Literal('validation'), Type.Literal('wiki')],
  {
    description:
      'Server-created session kind. Absent for chats the user started.'
  }
)

export const AgentSessionInfoSchema = Type.Object(
  {
    id: Type.String({ description: 'Chat session id.' }),
    taskIds: Type.Optional(
      Type.Array(Type.String(), {
        description:
          'Persistent task identifiers assigned by the server registry.'
      })
    ),
    blockedBySessionId: Type.Optional(
      Type.String({
        description:
          'Successor chat that temporarily makes this chat read-only.'
      })
    ),
    reserved: Type.Optional(
      Type.Boolean({
        description: 'Handoff preparation temporarily blocks new commands.'
      })
    ),
    hasInitialContext: Type.Optional(
      Type.Boolean({
        description: 'A handoff context awaits the first user prompt.'
      })
    ),
    presetId: Type.String({ description: 'Preset of the agent.' }),
    name: Type.String({ description: 'Chat name in the UI.' }),
    kind: Type.Optional(AgentSessionKindSchema),
    status: AgentSessionStatusSchema,
    reviewId: Nullable(
      Type.String({ description: 'Review of the chat. Else null.' })
    ),
    autoApprove: Type.Boolean({
      description: 'The server answers permission requests itself.'
    }),
    error: Nullable(
      Type.String({
        description: 'Why the session could not start. Else null.'
      })
    ),
    retired: Type.Optional(
      Type.Boolean({
        description:
          'The session is finished and open for inspection. A new chat closes it to get the slot.'
      })
    )
  },
  { description: 'A chat session.' }
)

export const AgentFileSearchResponseSchema = Type.Object(
  {
    paths: Type.Array(Type.String(), {
      description:
        'Repository-relative paths, best match first. A directory path ends with a slash.'
    })
  },
  { description: 'Files and directories for the context picker.' }
)

export const AgentEventsHeaders = Type.Object({
  'last-event-id': Type.Optional(
    Type.String({
      description:
        'Last event id that the client got. Events after it come again.'
    })
  )
})

export const AgentStreamSchema = Type.String({
  description:
    'Server-sent events: connected, then agent (AgentStreamEnvelope, SSE id = event id; ui carries an agent surface snapshot and delta; a clear event empties the transcript; a commands event replaces the slash command list; a turn-usage event ends every turn), state (AgentSessionState, with the slash commands, the context load and the usage of the last turn), gap ({ sessionId }) and sessions (reread the list).'
})

export const ChainStopBody = Type.Object(
  {
    chainId: Type.String({ description: 'Stopped chain ID.' }),
    resume: Type.Boolean({
      description: 'Reset counters and resume the chain.'
    })
  },
  {
    additionalProperties: false,
    description: 'Decision about a stopped agent chain.'
  }
)

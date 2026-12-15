import { Type } from '@sinclair/typebox'
import { MAX_UI_MESSAGES_PER_CALL } from './constants.ts'
export const UiRenderBody = Type.Object(
  {
    messages: Type.Array(Type.Unknown(), {
      minItems: 1,
      maxItems: MAX_UI_MESSAGES_PER_CALL,
      description: 'A2UI v1.0 messages for one surface.'
    }),
    title: Type.Optional(
      Type.Union([
        Type.Null({ description: 'Clear the surface title.' }),
        Type.String({
          minLength: 1,
          maxLength: 80,
          description: 'Surface title.'
        })
      ])
    )
  },
  { additionalProperties: false, description: 'Atomic surface update.' }
)
export const UiCatalogBody = Type.Object(
  {},
  {
    additionalProperties: false,
    description: 'Read the A2UI catalog instructions.'
  }
)
export const UiActionContextItem = Type.Object(
  {
    kind: Type.Literal('ui-action', {
      description: 'User-selected agent UI action.'
    }),
    surfaceId: Type.String({ minLength: 1, description: 'Surface identity.' }),
    revision: Type.Integer({
      minimum: 1,
      description: 'Displayed surface revision.'
    }),
    name: Type.String({ minLength: 1, description: 'Declared action name.' }),
    sourceComponentId: Type.String({
      minLength: 1,
      description: 'Action source component.'
    }),
    timestamp: Type.String({ description: 'Action timestamp.' }),
    context: Type.Record(Type.String(), Type.Unknown(), {
      description: 'Action context.'
    }),
    userMessage: Type.Optional(
      Type.String({ description: 'Visible action message.' })
    ),
    metadata: Type.Optional(
      Type.Record(Type.String(), Type.Unknown(), {
        description: 'Action metadata.'
      })
    ),
    dataModel: Type.Optional(
      Type.Unknown({
        description: 'Model, only when requested by the surface.'
      })
    )
  },
  {
    additionalProperties: false,
    description: 'Untrusted form data selected by the user.'
  }
)
export const UiRenderResultSchema = Type.Union([
  Type.Object({
    applied: Type.Literal(true, { description: 'Update accepted.' }),
    surfaceId: Type.String({ description: 'Surface identity.' }),
    revision: Type.Integer({ description: 'New revision.' }),
    components: Type.Integer({ description: 'Component count.' }),
    deleted: Type.Optional(Type.Boolean({ description: 'Surface deleted.' }))
  }),
  Type.Object({
    applied: Type.Literal(false, { description: 'Update rejected.' }),
    errors: Type.Array(
      Type.Object({
        messageIndex: Type.Integer({ description: 'Message index.' }),
        code: Type.String({ description: 'Error code.' }),
        path: Type.String({ description: 'Error path.' }),
        message: Type.String({ description: 'Error explanation.' })
      }),
      { description: 'Validation errors.' }
    )
  })
])

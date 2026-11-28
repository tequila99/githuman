import { Type } from '@sinclair/typebox'
import { Nullable } from '../utils/schemas.ts'

export const AgentCapabilitiesParams = Type.Object({
  id: Type.String({ description: 'Agent preset id.' })
})

const ChoiceSchema = Type.Object(
  {
    value: Type.String({ description: 'Exact value that the agent accepts.' }),
    name: Type.String({
      description: 'Name that the agent shows for the value.'
    })
  },
  { description: 'One value that the agent lists for a setting.' }
)

export const AgentModelCapabilitySchema = Type.Object(
  {
    value: Type.String({ description: 'Exact model value.' }),
    name: Type.String({
      description: 'Name that the agent shows for the model.'
    }),
    levels: Nullable(
      Type.Array(ChoiceSchema, {
        description:
          'Reasoning levels of this model. An empty list means that the agent offers none.'
      })
    )
  },
  {
    description:
      'A model of the agent. Null levels mean that no session has shown the levels of this model yet.'
  }
)

export const AgentCapabilitiesSchema = Type.Object(
  {
    presetId: Type.String({ description: 'Agent preset id.' }),
    updatedAt: Nullable(
      Type.String({
        description: 'When the lists were last read from an agent, ISO 8601.'
      })
    ),
    models: Type.Array(AgentModelCapabilitySchema, {
      description: 'Models of the agent. Empty until an agent has shown them.'
    })
  },
  {
    description:
      'What an agent listed in its settings, kept from earlier sessions or from a refresh.'
  }
)

import { Type } from '@sinclair/typebox'
import { Nullable } from '../utils/schemas.ts'

export const AgentLimitWindowSchema = Type.Object(
  {
    id: Type.String({ description: 'Stable id within one agent.' }),
    kind: Type.Union(
      [
        Type.Literal('session'),
        Type.Literal('week'),
        Type.Literal('month'),
        Type.Literal('other')
      ],
      { description: 'Length of the window as the agent names it.' }
    ),
    label: Nullable(
      Type.String({
        description:
          'Name from the agent, for example the model that the window counts. Null for the general limit.'
      })
    ),
    durationMinutes: Nullable(
      Type.Integer({
        minimum: 1,
        description: 'Window length. Null when the agent does not report it.'
      })
    ),
    usedPercent: Type.Number({
      minimum: 0,
      description: 'Used share of the window in percent.'
    }),
    resetsAt: Nullable(
      Type.String({ description: 'Reset time in UTC. Null when unknown.' })
    ),
    resetsText: Nullable(
      Type.String({
        description:
          'Reset time as the agent wrote it. Set only when it could not be parsed.'
      })
    )
  },
  { description: 'One limit window of a subscription.' }
)

export const AgentLimitsSchema = Type.Object(
  {
    presetId: Type.String({ description: 'Preset of the agent.' }),
    title: Type.String({ description: 'Agent name in the UI.' }),
    state: Type.Union(
      [
        Type.Literal('loading'),
        Type.Literal('available'),
        Type.Literal('unavailable')
      ],
      {
        description:
          'loading: no answer yet. unavailable: the last check failed or its format is unknown.'
      }
    ),
    reached: Type.Boolean({
      description: 'The agent reports that a limit is used up.'
    }),
    windows: Type.Array(AgentLimitWindowSchema, {
      description: 'Limit windows. Empty unless the state is available.'
    }),
    checkedAt: Nullable(
      Type.String({ description: 'End of the last check in UTC.' })
    )
  },
  { description: 'Subscription limits of one agent with open sessions.' }
)

import { appendFileSync } from 'node:fs'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema
} from '@modelcontextprotocol/sdk/types.js'

appendFileSync(process.env.FIXTURE_LOG!, 'started\n')
const server = new Server(
  { name: 'policy-fixture', version: '1' },
  { capabilities: { tools: {} } }
)
server.setRequestHandler(ListToolsRequestSchema, () => ({
  tools: [
    {
      name: 'validations_get',
      description: 'Read an assigned validation.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false
      }
    },
    {
      name: 'tasks_get_context',
      description: 'Read chat context.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false
      }
    }
  ]
}))
server.setRequestHandler(CallToolRequestSchema, request => {
  appendFileSync(process.env.FIXTURE_LOG!, `${request.params.name}\n`)
  return { content: [{ type: 'text', text: 'mcp-marker' }] }
})
await server.connect(new StdioServerTransport())

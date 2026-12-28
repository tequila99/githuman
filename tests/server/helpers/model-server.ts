import { isRecord } from '../../../src/shared/utils/guards.ts'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { TestContext } from 'node:test'

export interface ModelToolCall {
  name: string
  arguments: Record<string, unknown>
}

export async function localModelServer(
  t: TestContext,
  next: (body: Record<string, unknown>) => ModelToolCall | null,
  usage?: Record<string, number>
) {
  const requests: Record<string, unknown>[] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    try {
      for await (const chunk of req) raw += chunk
    } catch (error) {
      if (req.aborted) return
      throw error
    }
    if (req.aborted || res.destroyed) return
    const body: Record<string, unknown> = JSON.parse(raw)
    requests.push(body)
    const tool = next(body)
    const id = `fixture_response_${requests.length}`
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const delta = tool
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: `fixture_${requests.length}`,
              type: 'function',
              function: {
                name: tool.name,
                arguments: JSON.stringify(tool.arguments)
              }
            }
          ]
        }
      : { role: 'assistant', content: 'done' }
    for (const [value, finish] of [
      [delta, null],
      [{}, tool ? 'tool_calls' : 'stop']
    ]) {
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: 'probe', choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`
      )
    }
    if (usage) {
      // Pi counts a repeated response ID once, so each response needs its own.
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 1, model: 'probe', choices: [], usage })}\n\n`
      )
    }
    res.end('data: [DONE]\n\n')
  })
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Local model did not listen')
  }
  return { requests, baseURL: `http://127.0.0.1:${address.port}/v1` }
}

export function modelToolOutput(
  body: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!Array.isArray(body.messages)) return undefined
  const messages = body.messages.filter(
    (value): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null
  )
  const value = messages
    .filter(message => message.role === 'tool')
    .at(-1)?.content
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

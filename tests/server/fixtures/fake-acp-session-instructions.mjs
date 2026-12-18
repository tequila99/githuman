import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

// Capture the request before an ACP SDK can strip extension fields.
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  let result
  switch (method) {
    case 'initialize':
      result = {
        ...JSON.parse(process.env.FAKE_INIT ?? '{}'),
        protocolVersion: 1
      }
      break
    case 'session/new':
      appendFileSync(
        process.env.FAKE_REQUESTS_FILE,
        JSON.stringify({
          method,
          systemPrompt: params.systemPrompt,
          _meta: params['_meta']
        }) + '\n'
      )
      result = {
        sessionId: 'fake-instructions',
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: 'm1',
            options: [{ value: 'm1', name: 'Model 1' }]
          }
        ]
      }
      break
    case 'session/prompt':
      appendFileSync(
        process.env.FAKE_REQUESTS_FILE,
        JSON.stringify({ method, params }) + '\n'
      )
      result = { stopReason: 'end_turn' }
      break
    default:
      if (id !== undefined) {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: 'Method not found' }
          }) + '\n'
        )
      }
      continue
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

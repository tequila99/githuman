#!/usr/bin/env node
import { createReadStream, createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'

if (process.argv.includes('--help')) {
  console.log(
    '--mode --no-session --no-extensions --no-skills --no-prompt-templates --no-themes --no-context-files --no-builtin-tools --offline'
  )
  process.exit(0)
}
const control = createWriteStream('', { fd: 3 })
const send = (type, fields = {}) =>
  control.write(
    JSON.stringify({
      ...fields,
      type,
      version: 1,
      nonce: process.env.GITHUMAN_PI_NONCE
    }) + '\n'
  )
send('hello')
createInterface({ input: createReadStream('', { fd: 4 }) }).on('line', line => {
  const frame = JSON.parse(line)
  if (frame.type === 'configure') {
    send('ready', { profile: frame.profile, registryGeneration: 1 })
  }
  if (frame.type === 'begin') send('begun', { generation: frame.generation })
})
const emit = event => process.stdout.write(JSON.stringify(event) + '\n')
createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line)
  if (request.type === 'prompt' && request.message === 'active') {
    let updates = 0
    const timer = setInterval(() => {
      emit({ type: 'message_update' })
      if (++updates === 15) {
        clearInterval(timer)
        emit({ type: 'agent_end' })
        emit({ type: 'response', id: request.id, success: true, data: {} })
      }
    }, 100)
    return
  }
  // Leave the prompt RPC unresolved to verify that the session timer owns it.
  if (request.type === 'prompt') return
  const data =
    request.type === 'get_state'
      ? { model: { id: 'test', provider: 'test' }, thinkingLevel: 'off' }
      : request.type === 'get_available_models'
        ? { models: [] }
        : request.type === 'get_available_thinking_levels'
          ? { levels: ['off'] }
          : {}
  emit({ type: 'response', id: request.id, success: true, data })
})

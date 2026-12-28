import {
  localModelServer,
  type ModelToolCall
} from '../../../helpers/model-server.ts'
export {
  modelToolOutput,
  type ModelToolCall
} from '../../../helpers/model-server.ts'
import { writeFile } from 'node:fs/promises'
import { join, dirname, delimiter, isAbsolute } from 'node:path'
import type { TestContext } from 'node:test'

export async function localModel(
  t: TestContext,
  dir: string,
  next: (body: Record<string, unknown>) => ModelToolCall | null,
  usage?: Record<string, number>
) {
  const { requests, baseURL } = await localModelServer(t, next, usage)
  await writeFile(
    join(dir, 'settings.json'),
    JSON.stringify({ defaultProvider: 'probe', defaultModel: 'probe' })
  )
  await writeFile(
    join(dir, 'models.json'),
    JSON.stringify({
      providers: {
        probe: {
          baseUrl: baseURL,
          api: 'openai-completions',
          apiKey: 'fixture',
          models: [
            {
              id: 'probe',
              name: 'probe',
              reasoning: false,
              input: ['text'],
              contextWindow: 32000,
              maxTokens: 1024,
              // Prices matter only to a test that also sets usage.
              cost: { input: 1, output: 10, cacheRead: 0, cacheWrite: 0 }
            },
            {
              id: 'probe-thinking',
              name: 'probe-thinking',
              reasoning: true,
              input: ['text'],
              contextWindow: 32000,
              maxTokens: 1024,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
            }
          ]
        }
      }
    })
  )
  return requests
}

export function usePiEnvironment(
  t: TestContext,
  dir: string,
  command: string
): void {
  const keys = [
    'HOME',
    'PATH',
    'PI_CODING_AGENT_DIR',
    'PI_ACP_PI_COMMAND',
    'GITHUMAN_PI_PROFILE'
  ] as const
  const previous = keys.map(key => [key, process.env[key]] as const)
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  })
  process.env.HOME = dir
  process.env.PI_CODING_AGENT_DIR = dir
  process.env.GITHUMAN_PI_PROFILE = 'chat'
  delete process.env.PI_ACP_PI_COMMAND
  if (isAbsolute(command)) {
    process.env.PATH = `${dirname(command)}${delimiter}${process.env.PATH ?? ''}`
  }
}

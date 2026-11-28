import type { FastifyInstance } from 'fastify'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import type { TerminalCapability } from '../../shared/terminal/types.ts'
import { getAppVersion } from '../app-version.ts'
import type { RepositoryStatus } from '../../shared/app/types.ts'
import { AppInfoSchema } from '../../shared/app/schemas.ts'

export async function appInfoRoutes(
  app: FastifyInstance,
  options: {
    terminalCapability: () => Promise<TerminalCapability>
    repository: () => RepositoryStatus
  }
): Promise<void> {
  app.withTypeProvider<TypeBoxTypeProvider>().get(
    '/api/app-info',
    {
      schema: {
        tags: ['app'],
        summary: 'Server version',
        response: { 200: AppInfoSchema }
      }
    },
    async () => {
      return {
        version: getAppVersion(),
        terminal: await options.terminalCapability(),
        repository: options.repository()
      }
    }
  )
}

import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../server/app.ts'
import { createFileDatabase } from '../server/db/index.ts'
import { resolveDbPrefix, type ServeOptions } from './config.ts'
import { loadAgentPresets } from '../server/config/agents.ts'
import { AGENT_LIMIT_PROBES } from '../server/adapters/agents/limits/index.ts'
import {
  describeUnavailable,
  detectRepository,
  type RepositoryDetection
} from '../server/utils/detect-repository.ts'
import { WILDCARD_HOSTS } from '../server/utils/lan-addresses.ts'

export interface RunningServer {
  app: FastifyInstance
  url: string
}

function resolveStaticRoot(): string | undefined {
  // Compiled layout: dist/cli/server-runtime.js sits next to dist/web/.
  // fileURLToPath (not URL.pathname) is required so this survives a percent-
  // encoded install path or a Windows drive letter (`file:///C:/...`).
  const candidatePath = fileURLToPath(new URL('../web', import.meta.url))

  return existsSync(join(candidatePath, 'index.html'))
    ? candidatePath
    : undefined
}

/** Best-effort opens `url` in the OS default browser — never throws or blocks startup. */
function openBrowser(url: string): void {
  const [command, args] =
    process.platform === 'darwin'
      ? (['open', [url]] as const)
      : process.platform === 'win32'
        ? (['cmd', ['/c', 'start', '""', url]] as const)
        : (['xdg-open', [url]] as const)
  execFile(command, args, () => {
    // Ignore failures (no GUI/browser available, headless CI, etc.) — the
    // startup message already printed the URL for the user to open by hand.
  })
}

export interface ResolvedRepository {
  repositoryPath: string
  /** Set in the mode without a repository (ADR 0138). */
  unavailable?: Extract<RepositoryDetection, { available: false }>
}

/** Resolves the repository root from cwd. Without a repository, the root is cwd itself. */
export async function resolveRepository(
  cwd: string
): Promise<ResolvedRepository> {
  const detection = await detectRepository(cwd)
  return detection.available
    ? { repositoryPath: detection.toplevel }
    : { repositoryPath: cwd, unavailable: detection }
}

/**
 * Path to the reviews SQLite file for a given repository, shared by `serve`,
 * `list` and `export`. `dbPrefix` defaults (via `resolveDbPrefix`) the same
 * way `parseServeArgs` does, so callers that don't care about it — like
 * `serve`/`list`/`export` reading each other's file, or tests — land on the
 * same path without having to thread the prefix through explicitly.
 */
export function resolveReviewsDbPath(
  repositoryPath: string,
  dbPrefix?: string
): string {
  const prefix = resolveDbPrefix(dbPrefix)
  return join(repositoryPath, '.githuman', `${prefix}reviews.db`)
}

/** `.githuman/<prefix>agents.json` — the user's agent launch-command overrides (ADR 0023). */
export function resolveAgentsConfigPath(
  repositoryPath: string,
  dbPrefix?: string
): string {
  return join(
    repositoryPath,
    '.githuman',
    `${resolveDbPrefix(dbPrefix)}agents.json`
  )
}

export async function startServer(
  options: ServeOptions
): Promise<RunningServer> {
  const warnedInstructionPresets = new Set<string>()
  const { repositoryPath, unavailable } = await resolveRepository(process.cwd())
  if (unavailable) {
    const message = describeUnavailable(unavailable)
    if (message) {
      console.error(message)
    }
  }
  const db = createFileDatabase(
    resolveReviewsDbPath(repositoryPath, options.dbPrefix)
  )

  // Agents and the terminal exist on every bind. Their hooks decide per
  // request: a request from this machine or a trusted device (ADR 0079).
  const app = buildApp({
    staticRoot: resolveStaticRoot(),
    repositoryPath,
    projectPath: process.cwd(),
    notesDir: options.notesDir,
    wikiDir: options.wikiDir,
    db,
    artifactPrefix: resolveDbPrefix(options.dbPrefix),
    watchFiles: true,
    ...(unavailable ? { repositoryUnavailable: unavailable.reason } : {}),
    apiDocs: options.apiDocs === true,
    // The server logs are off; validation debug lines go to the console.
    ...(options.debugValidation === true
      ? { onValidationDebug: (line: string) => console.log(line) }
      : {}),
    onMissingInstructionChannel: (sessionId, presetId) => {
      // The channel depends on the preset only, so one warning per preset is enough.
      if (warnedInstructionPresets.has(presetId)) return
      warnedInstructionPresets.add(presetId)
      console.warn(
        `Agent has no channel for session instructions (no-channel, session ${sessionId}, preset ${presetId}).`
      )
    },
    allowedHosts: options.allowedHosts ?? [],
    onPairingRequest: device =>
      console.log(
        `Pairing request from ${device.name} (${device.address}). Enter the code from the device in a localhost tab.`
      ),
    terminalEnabled: true,
    agentLimitProbes: AGENT_LIMIT_PROBES,
    agentPresets: loadAgentPresets(
      resolveAgentsConfigPath(repositoryPath, options.dbPrefix)
    )
  })

  const address = await app.listen({ port: options.port, host: options.host })
  // A wildcard bind reports its own address (`http://[::]:3847`), which is
  // not a local Host. The operator tab must use localhost to approve devices.
  const url = WILDCARD_HOSTS.has(options.host)
    ? `http://localhost:${new URL(address).port}`
    : address

  if (options.open) {
    openBrowser(url)
  }

  return { app, url }
}

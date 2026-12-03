import { randomBytes } from 'node:crypto'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../shared/artifacts/mcp-constants.ts'

// The full policy includes websearch.use, which older runtimes ignore.
export const OPENCODE_VALIDATOR_MIN_VERSION = '2.2.6'
// Parse the fixed lower bound once for all validation sessions.
const MINIMUM_VERSION = OPENCODE_VALIDATOR_MIN_VERSION.split('.').map(Number)
// Permissions and policies must grant the same native read-only tools.
const READ_TOOLS = ['read', 'glob', 'grep', 'list']
// Require a numeric release triple; capture the prerelease suffix, because a
// prerelease of the minimum version is older than the release itself.
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

export function supportsOpencodeValidator(
  version: string | undefined
): boolean {
  const match = version?.match(VERSION_PATTERN)
  if (!match) return false
  const actual = match.slice(1, 4).map(Number)
  if (!actual.every(Number.isSafeInteger)) return false
  for (let index = 0; index < MINIMUM_VERSION.length; index++) {
    if (actual[index] !== MINIMUM_VERSION[index]) {
      return actual[index] > MINIMUM_VERSION[index]
    }
  }
  // 2.2.6-beta.1 is older than 2.2.6 and may lack the websearch.use policy.
  return match[4] === undefined
}

export function createOpencodeValidatorProfile() {
  const agentName = `githuman-validator-${randomBytes(16).toString('hex')}`
  const permissions = [
    { action: '*', resource: '*', effect: 'ask' },
    ...READ_TOOLS.map(action => ({
      action,
      resource: '*',
      effect: 'allow'
    })),
    { action: 'execute', resource: '*', effect: 'deny' }
  ]
  const config = {
    default_agent: agentName,
    permissions,
    agents: {
      [agentName]: {
        mode: 'primary',
        description: 'GitHuman artifact validator',
        permissions
      }
    },
    policies: [
      { action: 'tool.use', resource: '*', effect: 'deny' },
      ...READ_TOOLS.map(tool => ({
        action: 'tool.use',
        resource: `${tool}:*`,
        effect: 'allow'
      })),
      {
        action: 'tool.use',
        resource: `${ARTIFACT_MCP_SERVER_NAME}_*:*`,
        effect: 'allow'
      },
      { action: 'tool.use', resource: 'external_directory:*', effect: 'deny' },
      { action: 'mcp.use', resource: '*', effect: 'deny' },
      {
        action: 'mcp.use',
        resource: ARTIFACT_MCP_SERVER_NAME,
        effect: 'allow'
      },
      ...['skill.use', 'plugin.use', 'websearch.use'].map(action => ({
        action,
        resource: '*',
        effect: 'deny'
      }))
    ]
  }
  return {
    agentName,
    config,
    env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }
  }
}

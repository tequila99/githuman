import { randomBytes } from 'node:crypto'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../shared/artifacts/mcp-constants.ts'
import { isAtLeastRelease } from '../../utils/release-version.ts'

// The full policy includes websearch.use, which older runtimes ignore.
const MINIMUM_VERSION = [2, 2, 6] as const
// Keep the diagnostic version tied to the validation threshold.
export const OPENCODE_VALIDATOR_MIN_VERSION = MINIMUM_VERSION.join('.')
// Permissions and policies must grant the same native read-only tools.
const READ_TOOLS = ['read', 'glob', 'grep', 'list']

export function supportsOpencodeValidator(
  version: string | undefined
): boolean {
  return isAtLeastRelease(version, MINIMUM_VERSION)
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

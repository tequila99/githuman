import type { NewSessionRequest } from '@agentclientprotocol/sdk'
import { ARTIFACT_TASK_INSTRUCTIONS } from '../../../shared/artifact-tools/instructions.ts'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../shared/artifacts/mcp-constants.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import { parseReleaseVersion } from '../../utils/release-version.ts'

// Identify the adapter by its handshake instead of its configurable preset.
const CLAUDE_ADAPTER = '@agentclientprotocol/claude-agent-acp'
// Trusted server texts for the system prompt. viaMcp marks text that the artifact MCP also sends.
const SESSION_INSTRUCTION_SOURCES = [
  {
    // MCP clients can expose tool names under a namespace.
    text: `${ARTIFACT_TASK_INSTRUCTIONS}
Tool names in these rules refer to the ${ARTIFACT_MCP_SERVER_NAME} MCP server. Use the names exposed by your client, including any namespace or prefix.`,
    viaMcp: true
  }
] as const

type InstructionChannel = 'acp' | 'claude-meta' | 'none'

export interface InstructionDelivery {
  channel: InstructionChannel
  reason:
    | 'sent'
    | 'mcp-visible'
    | 'no-channel'
    | 'not-eligible'
    | 'no-artifact-mcp'
}

interface InstructionContext {
  eligible: boolean
  hasArtifactMcp: boolean
  mcpVisible: boolean
}

// SDK 1.5.1 forwards the extension field without declaring it in the request type.
export interface SessionNewRequest extends NewSessionRequest {
  systemPrompt?: {
    mode: 'append'
    content: { type: 'text'; text: string }[]
  }
}

interface InstructionFields {
  systemPrompt?: NonNullable<SessionNewRequest['systemPrompt']>
  _meta?: { systemPrompt: { append: string } }
}

function agentInfo(init: unknown): Record<string, unknown> | undefined {
  return isRecord(init) && isRecord(init.agentInfo) ? init.agentInfo : undefined
}

export function selectInstructionChannel(init: unknown): InstructionChannel {
  if (isRecord(init) && isRecord(init.agentCapabilities)) {
    const capabilities = init.agentCapabilities.sessionCapabilities
    if (isRecord(capabilities) && isRecord(capabilities.systemPrompt)) {
      return 'acp'
    }
  }
  // Claude sees the artifact MCP instructions, so this channel is used only
  // by future sources with viaMcp: false.
  const info = agentInfo(init)
  if (info?.name === CLAUDE_ADAPTER) {
    const version = parseReleaseVersion(info.version)
    if (
      version &&
      !version.prerelease &&
      version.numbers[0] === 0 &&
      version.numbers[1] === 84
    ) {
      return 'claude-meta'
    }
  }
  return 'none'
}

export function hasVisibleMcpInstructions(
  init: unknown,
  localPi: boolean
): boolean {
  const name = agentInfo(init)?.name
  return localPi || name === CLAUDE_ADAPTER || name === 'OpenCode'
}

export function buildSessionInstructions({
  eligible,
  hasArtifactMcp,
  mcpVisible
}: InstructionContext): string | undefined {
  if (!eligible || !hasArtifactMcp) return undefined
  const text = SESSION_INSTRUCTION_SOURCES.filter(
    source => !source.viaMcp || !mcpVisible
  )
    .map(source => source.text)
    .join('\n\n')
  return text || undefined
}

export function prepareSessionInstructions(
  init: unknown,
  context: InstructionContext
): { delivery: InstructionDelivery; fields?: InstructionFields } {
  const channel = selectInstructionChannel(init)
  if (!context.eligible) {
    return { delivery: { channel, reason: 'not-eligible' } }
  }
  if (!context.hasArtifactMcp) {
    return { delivery: { channel, reason: 'no-artifact-mcp' } }
  }
  const text = buildSessionInstructions(context)
  if (!text) return { delivery: { channel, reason: 'mcp-visible' } }
  if (channel === 'none') return { delivery: { channel, reason: 'no-channel' } }
  return {
    delivery: { channel, reason: 'sent' },
    fields: sessionInstructionFields(channel, text)
  }
}

export function sessionInstructionFields(
  channel: Exclude<InstructionChannel, 'none'>,
  text: string
): InstructionFields {
  return channel === 'acp'
    ? { systemPrompt: { mode: 'append', content: [{ type: 'text', text }] } }
    : { _meta: { systemPrompt: { append: text } } }
}

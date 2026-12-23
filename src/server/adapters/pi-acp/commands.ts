import type { AvailableCommand } from '@agentclientprotocol/sdk'
import { isRecord } from '../../../shared/utils/guards.ts'

// Bounds the list before it reaches ACP. The server applies its own, smaller cap.
const MAX_PI_COMMANDS = 500

/**
 * Maps the `get_commands` data of pi RPC (extension commands, prompt templates
 * and `skill:` commands) to ACP commands. Pi runs each one when the prompt
 * starts with `/name`, so the adapter does not tell them apart.
 */
export function mapPiCommands(
  data: Record<string, unknown>
): AvailableCommand[] {
  if (!Array.isArray(data.commands)) return []
  const commands: AvailableCommand[] = []
  for (const entry of data.commands) {
    if (commands.length >= MAX_PI_COMMANDS) break
    if (!isRecord(entry) || typeof entry.name !== 'string' || !entry.name) {
      continue
    }
    commands.push({
      name: entry.name,
      description:
        typeof entry.description === 'string' ? entry.description : ''
    })
  }
  return commands
}

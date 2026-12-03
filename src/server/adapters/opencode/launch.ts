import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import type { AgentPreset } from '../../../shared/agents/types.ts'
import { resolveOnPath } from '../../utils/executable.ts'

// Freeze the executable before preset environment overrides can change PATH.
const OPENCODE_COMMAND =
  resolveOnPath('opencode') ??
  resolveOnPath(join(homedir(), '.opencode/bin/opencode')) ??
  'opencode'

export function localOpencodeLaunch(): { command: string; args: ['acp'] } {
  return { command: OPENCODE_COMMAND, args: ['acp'] }
}

export function isLocalOpencodeLaunch(preset: AgentPreset): boolean {
  return (
    isAbsolute(OPENCODE_COMMAND) &&
    preset.command === OPENCODE_COMMAND &&
    preset.args.length === 1 &&
    preset.args[0] === 'acp'
  )
}

export function isOpencodeLaunch(preset: AgentPreset): boolean {
  return preset.id === 'opencode' || basename(preset.command) === 'opencode'
}

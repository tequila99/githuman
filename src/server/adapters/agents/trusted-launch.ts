import type { AgentPreset } from '../../../shared/agents/types.ts'
import { isLocalPiLaunch } from '../pi-acp/launch.ts'
import { isLocalOpencodeLaunch } from '../opencode/launch.ts'

export type TrustedLaunchKind = 'pi' | 'opencode'

export function trustedLaunchKind(
  preset: AgentPreset
): TrustedLaunchKind | undefined {
  if (isLocalPiLaunch(preset)) return 'pi'
  if (isLocalOpencodeLaunch(preset)) return 'opencode'
  return undefined
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isAbsolute } from 'node:path'
import { trustedLaunchKind } from '../../../../src/server/adapters/agents/trusted-launch.ts'
import { localPiLaunch } from '../../../../src/server/adapters/pi-acp/launch.ts'
import { localOpencodeLaunch } from '../../../../src/server/adapters/opencode/launch.ts'
import { startsWithAutoApprove } from '../../../../src/server/services/agent/session-registry.ts'

test('trusted launches use exact descriptors, not preset identities', () => {
  for (const [kind, descriptor] of [
    ['pi', localPiLaunch()],
    ['opencode', localOpencodeLaunch()]
  ] as const) {
    const preset = {
      id: 'custom',
      title: 'Custom',
      ...descriptor,
      autoApprovesEdits: true
    }
    const trusted = isAbsolute(descriptor.command)
    assert.equal(trustedLaunchKind(preset), trusted ? kind : undefined)
    assert.equal(
      trustedLaunchKind({ ...preset, args: [...preset.args, '--extra'] }),
      undefined
    )
    assert.equal(trustedLaunchKind({ ...preset, command: 'other' }), undefined)
    assert.equal(startsWithAutoApprove(preset), kind === 'pi')
  }
  assert.equal(
    trustedLaunchKind({
      id: 'pi',
      title: 'pi',
      command: 'other',
      args: [],
      autoApprovesEdits: true
    }),
    undefined
  )
})

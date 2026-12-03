import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createOpencodeValidatorProfile,
  supportsOpencodeValidator,
  OPENCODE_VALIDATOR_MIN_VERSION
} from '../../../../src/server/adapters/opencode/profile.ts'
import { ARTIFACT_MCP_SERVER_NAME } from '../../../../src/shared/artifacts/mcp-constants.ts'

test('validator profiles use unique 128-bit names and an exact ordered policy', () => {
  const profile = createOpencodeValidatorProfile()
  const second = createOpencodeValidatorProfile()
  assert.match(profile.agentName, /^githuman-validator-[a-f0-9]{32}$/)
  assert.notEqual(profile.agentName, second.agentName)
  assert.equal(profile.config.default_agent, profile.agentName)
  assert.deepEqual(Object.keys(profile.config.agents), [profile.agentName])
  assert.equal(profile.config.agents[profile.agentName]?.mode, 'primary')
  const permissions = [
    { action: '*', resource: '*', effect: 'ask' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'glob', resource: '*', effect: 'allow' },
    { action: 'grep', resource: '*', effect: 'allow' },
    { action: 'list', resource: '*', effect: 'allow' },
    { action: 'execute', resource: '*', effect: 'deny' }
  ]
  assert.deepEqual(profile.config.permissions, permissions)
  assert.deepEqual(
    profile.config.agents[profile.agentName]?.permissions,
    permissions
  )
  assert.deepEqual(profile.config.policies, [
    { action: 'tool.use', resource: '*', effect: 'deny' },
    { action: 'tool.use', resource: 'read:*', effect: 'allow' },
    { action: 'tool.use', resource: 'glob:*', effect: 'allow' },
    { action: 'tool.use', resource: 'grep:*', effect: 'allow' },
    { action: 'tool.use', resource: 'list:*', effect: 'allow' },
    {
      action: 'tool.use',
      resource: `${ARTIFACT_MCP_SERVER_NAME}_*:*`,
      effect: 'allow'
    },
    { action: 'tool.use', resource: 'external_directory:*', effect: 'deny' },
    { action: 'mcp.use', resource: '*', effect: 'deny' },
    { action: 'mcp.use', resource: ARTIFACT_MCP_SERVER_NAME, effect: 'allow' },
    { action: 'skill.use', resource: '*', effect: 'deny' },
    { action: 'plugin.use', resource: '*', effect: 'deny' },
    { action: 'websearch.use', resource: '*', effect: 'deny' }
  ])
  assert.deepEqual(
    JSON.parse(profile.env.OPENCODE_CONFIG_CONTENT),
    profile.config
  )
  assert.equal(OPENCODE_VALIDATOR_MIN_VERSION, '2.2.6')
})

for (const version of [
  '2.2.6',
  '2.2.6+build.2',
  '2.2.7-beta.1',
  '2.2.10',
  '2.4.4',
  '3.0.0',
  '10.0.0'
]) {
  test(`supported numeric OpenCode release: ${version}`, () =>
    assert.equal(supportsOpencodeValidator(version), true))
}
for (const version of [
  undefined,
  '',
  '2.2.5',
  // A prerelease of the minimum version is older than the release itself.
  '2.2.6-beta.1',
  '2.2.6-rc.1+build.2',
  '2.1.99',
  '1.999.999',
  'v2.4.4',
  '2.4',
  '2.4.4.0',
  '2.4.4 garbage',
  '02.4.4',
  '2.4.4-',
  '2.4.4+bad..build',
  '2.4.4\n',
  '99999999999999999999.0.0'
]) {
  test(`unsupported or malformed OpenCode release: ${String(version)}`, () =>
    assert.equal(supportsOpencodeValidator(version), false))
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'

for (const incoming of [false, true]) {
  test(
    `pi bridge closes with an observable reason after inactivity (bus turn=${incoming})`,
    { timeout: 15000 },
    async t => {
      const failed = Promise.withResolvers<void>()
      const session = new AgentSession({
        preset: {
          id: 'pi-deadline-fixture',
          title: 'pi fixture',
          command: process.execPath,
          args: [
            '--import',
            fileURLToPath(
              new URL('./fixtures/short-idle.mjs', import.meta.url)
            ),
            fileURLToPath(
              new URL('../../../../src/cli/index.ts', import.meta.url)
            ),
            'pi-acp',
            '--stdio'
          ],
          env: {
            PI_ACP_PI_COMMAND: fileURLToPath(
              new URL('./fixtures/silent-runtime.mjs', import.meta.url)
            )
          },
          autoApprovesEdits: true
        },
        name: 'Deadline test',
        cwd: process.cwd()
      })
      t.after(() => session.close())
      await session.start()
      assert.equal(session.info().status, 'ready', session.info().error ?? '')
      session.prompt([{ type: 'text', text: 'active' }], { text: 'active' })
      const activeDeadline = Date.now() + 5000
      while (session.status === 'busy') {
        assert.ok(Date.now() < activeDeadline, 'active turn did not finish')
        await delay(20)
      }
      assert.equal(session.info().status, 'ready', session.info().error ?? '')
      session.prompt(
        [{ type: 'text', text: 'silent' }],
        { text: 'silent' },
        incoming
          ? {
              cause: {
                id: 'fixture-message',
                seq: 1,
                chainId: 'fixture-chain',
                hop: 1
              },
              senders: ['fixture'],
              onFailed: () => {
                failed.resolve()
              }
            }
          : undefined
      )
      const closedDeadline = Date.now() + 5000
      while (session.status !== 'closed') {
        assert.ok(Date.now() < closedDeadline, 'silent bridge did not close')
        await delay(20)
      }
      if (incoming) await failed.promise
      assert.match(
        session.info().error ?? '',
        /Pi turn inactivity timeout exceeded/
      )
      assert.equal(session.canWake, false)
      assert.throws(() => session.assertCanPrompt(), /closed/)
    }
  )
}

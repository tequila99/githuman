import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { AgentSession } from '../../../../src/server/services/agent/agent-session.ts'

// Subscribe before prompt(), because a loaded process can deliver several status updates together.
function nextStatus(session: AgentSession, wanted: 'ready' | 'closed') {
  const result = Promise.withResolvers<void>()
  const unsubscribe = session.onEvent(({ event }) => {
    if (event.type === 'status' && event.status === wanted) {
      unsubscribe()
      result.resolve()
    }
  })
  return { promise: result.promise, unsubscribe }
}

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
      const active = nextStatus(session, 'ready')
      t.after(active.unsubscribe)
      session.prompt([{ type: 'text', text: 'active' }], { text: 'active' })
      await active.promise
      assert.equal(session.info().status, 'ready', session.info().error ?? '')
      const closed = nextStatus(session, 'closed')
      t.after(closed.unsubscribe)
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
      await closed.promise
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

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNotesWriterRecovery } from '@/utils/notes/writer-lock-recovery'
import { ApiRequestError } from '@/api/client'

const lock = { path: '/notes/.githuman-writer.lock', version: 'a'.repeat(64) }
function blocked() {
  return new ApiRequestError('Empty lock', 423, 'GHT_NOTES_EMPTY_WRITER_LOCK')
}

test('confirmation recovers once and retries the original operation', async () => {
  const recovery = createNotesWriterRecovery()
  const calls: string[] = []
  recovery.onConfirmation(async (value, recover) => {
    assert.deepEqual(value, lock)
    calls.push('confirm')
    await recover()
    return true
  })
  const result = await recovery.run(
    async () => {
      calls.push('action')
      if (calls.length === 1) throw blocked()
      return 'saved'
    },
    async () => {
      calls.push('inspect')
      return lock
    },
    async value => {
      assert.deepEqual(value, lock)
      calls.push('recover')
    }
  )
  assert.equal(result, 'saved')
  assert.deepEqual(calls, ['action', 'inspect', 'confirm', 'recover', 'action'])
})

test('cancelling preserves the error and never recovers or retries', async () => {
  const recovery = createNotesWriterRecovery()
  let actions = 0
  const error = blocked()
  recovery.onConfirmation(async () => false)
  await assert.rejects(
    recovery.run(
      async () => {
        actions++
        throw error
      },
      async () => lock,
      async () => assert.fail('must not recover')
    ),
    error
  )
  assert.equal(actions, 1)
})

test('parallel operations share one confirmation and resume after recovery', async () => {
  const recovery = createNotesWriterRecovery()
  let inspectCount = 0
  let confirmCount = 0
  let recoverCount = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  recovery.onConfirmation(async (_lock, recover) => {
    confirmCount++
    await gate
    await recover()
    return true
  })
  const action = (value: string) => {
    let count = 0
    return recovery.run(
      async () => {
        if (++count === 1) throw blocked()
        return value
      },
      async () => {
        inspectCount++
        return lock
      },
      async () => {
        recoverCount++
      }
    )
  }
  const a = action('a')
  const b = action('b')
  await new Promise<void>(resolve => setImmediate(resolve))
  release()
  assert.deepEqual(await Promise.all([a, b]), ['a', 'b'])
  assert.equal(inspectCount, 1)
  assert.equal(confirmCount, 1)
  assert.equal(recoverCount, 1)
})

test('failed recovery does not retry the original operation', async () => {
  const recovery = createNotesWriterRecovery()
  let actions = 0
  recovery.onConfirmation(async (_lock, recover) => {
    await recover()
    return true
  })
  await assert.rejects(
    recovery.run(
      async () => {
        actions++
        throw blocked()
      },
      async () => lock,
      async () => {
        throw new Error('Owner changed')
      }
    ),
    /Owner changed/
  )
  assert.equal(actions, 1)
})

test('a retry failure is returned without a second prompt', async () => {
  const recovery = createNotesWriterRecovery()
  let prompts = 0
  let actions = 0
  recovery.onConfirmation(async (_lock, recover) => {
    prompts++
    await recover()
    return true
  })
  await assert.rejects(
    recovery.run(
      async () => {
        actions++
        throw blocked()
      },
      async () => lock,
      async () => {}
    ),
    { code: 'GHT_NOTES_EMPTY_WRITER_LOCK' }
  )
  assert.equal(actions, 2)
  assert.equal(prompts, 1)
})

test('unrelated errors and an unmounted confirmation handler never trigger recovery', async () => {
  const recovery = createNotesWriterRecovery()
  const unregister = recovery.onConfirmation(async () =>
    assert.fail('must not confirm')
  )
  await assert.rejects(
    recovery.run(
      async () => {
        throw new ApiRequestError('Version conflict', 409, 'GHT_NOTE_CONFLICT')
      },
      async () => assert.fail('must not inspect'),
      async () => assert.fail('must not recover')
    ),
    { code: 'GHT_NOTE_CONFLICT' }
  )
  unregister()
  await assert.rejects(
    recovery.run(
      async () => {
        throw blocked()
      },
      async () => assert.fail('must not inspect'),
      async () => assert.fail('must not recover')
    ),
    { code: 'GHT_NOTES_EMPTY_WRITER_LOCK' }
  )
})

test('cancelled confirmation is not reopened by background reads, but explicit retries can reopen it', async () => {
  const recovery = createNotesWriterRecovery()
  let prompts = 0
  recovery.onConfirmation(async () => {
    prompts++
    return false
  })
  const read = () =>
    recovery.run(
      async () => {
        throw blocked()
      },
      async () => lock,
      async () => assert.fail('must not recover'),
      false
    )
  await assert.rejects(read())
  await assert.rejects(read())
  assert.equal(prompts, 1)
  recovery.allowConfirmation()
  await assert.rejects(read())
  assert.equal(prompts, 2)
  await assert.rejects(
    recovery.run(
      async () => {
        throw blocked()
      },
      async () => lock,
      async () => assert.fail('must not recover')
    )
  )
  assert.equal(prompts, 3)
})

test('an explicit action does not inherit a skipped background check', async () => {
  const recovery = createNotesWriterRecovery()
  let prompts = 0
  recovery.onConfirmation(async () => {
    prompts++
    return false
  })
  const failing = (interactive: boolean, inspect = async () => lock) =>
    recovery.run(
      async () => {
        throw blocked()
      },
      inspect,
      async () => assert.fail('must not recover'),
      interactive
    )
  await assert.rejects(failing(false))
  assert.equal(prompts, 1)
  let release!: () => void
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const background = failing(false, async () => {
    await gate
    return lock
  })
  await new Promise<void>(resolve => setImmediate(resolve))
  const explicit = failing(true)
  release()
  await assert.rejects(background)
  await assert.rejects(explicit)
  assert.equal(prompts, 2)
})

test('an explicit action shares a prompt that a background check opened', async () => {
  const recovery = createNotesWriterRecovery()
  let prompts = 0
  recovery.onConfirmation(async () => {
    prompts++
    await new Promise<void>(resolve => setImmediate(resolve))
    return false
  })
  const failing = (interactive: boolean) =>
    recovery.run(
      async () => {
        throw blocked()
      },
      async () => lock,
      async () => assert.fail('must not recover'),
      interactive
    )
  const background = failing(false)
  const explicit = failing(true)
  await assert.rejects(background)
  await assert.rejects(explicit)
  assert.equal(prompts, 1)
})

test('an inspection failure retries the original operation once without a prompt', async () => {
  const recovery = createNotesWriterRecovery()
  recovery.onConfirmation(async () => assert.fail('must not confirm'))
  let actions = 0
  const result = await recovery.run(
    async () => {
      if (++actions === 1) throw blocked()
      return 'saved'
    },
    async () => {
      throw new ApiRequestError('Lock is gone', 400)
    },
    async () => assert.fail('must not recover')
  )
  assert.equal(result, 'saved')
  assert.equal(actions, 2)
  const error = new ApiRequestError('Active writer', 400)
  actions = 0
  await assert.rejects(
    recovery.run(
      async () => {
        if (++actions === 1) throw blocked()
        throw error
      },
      async () => {
        throw new ApiRequestError('Not empty', 400)
      },
      async () => assert.fail('must not recover')
    ),
    error
  )
  assert.equal(actions, 2)
})

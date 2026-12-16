import { shallowRef } from 'vue'
import { uid } from 'quasar'
import { ApiRequestError } from '@/api/client'
import type {
  AgentStartChoice,
  ScanWikiIngestInput,
  StartWikiIngestInput,
  WikiIngestScan
} from '@/api/types'
import { errorMessage } from '@/utils/error-message'
import { delay } from '@/utils/delay'

/** Pause before the single retry. A restarting server needs time to accept requests again. */
const RETRY_DELAY_MS = 1000

interface QueueCounts {
  created: number
  rejected: number
  uncertain: number
}

/** Scan result that the user confirms. The input and the choice stay as they were at scan time. */
interface FolderIngestPlan {
  input: ScanWikiIngestInput
  launch: AgentStartChoice
  scan: WikiIngestScan
}

async function enqueue(
  input: StartWikiIngestInput,
  start: (input: StartWikiIngestInput) => Promise<unknown>,
  wait: (ms: number) => Promise<void>
): Promise<keyof QueueCounts> {
  try {
    await start(input)
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408
    ) {
      return 'rejected'
    }
    // The first request may already have reached the server.
    await wait(RETRY_DELAY_MS)
    try {
      await start(input)
    } catch {
      return 'uncertain'
    }
  }
  return 'created'
}

export function useFolderIngest(actions: {
  scan: (input: ScanWikiIngestInput) => Promise<WikiIngestScan>
  start: (input: StartWikiIngestInput) => Promise<unknown>
  empty: (result: WikiIngestScan) => void
  finished: (counts: QueueCounts) => void
  wait?: (ms: number) => Promise<void>
}) {
  const busy = shallowRef(false)
  const error = shallowRef<string | null>(null)
  const plan = shallowRef<FolderIngestPlan | null>(null)
  const sent = shallowRef(0)

  async function scanFolder(
    input: ScanWikiIngestInput,
    choice: AgentStartChoice
  ) {
    const frozen = { ...input }
    const launch = { ...choice }
    const result = await actions.scan(frozen)
    if (!result.candidates.length) {
      actions.empty(result)
      return
    }
    plan.value = { input: frozen, launch, scan: result }
  }

  async function send({ input, launch, scan }: FolderIngestPlan) {
    const { storageId, wikiId } = input
    const counts: QueueCounts = { created: 0, rejected: 0, uncertain: 0 }
    sent.value = 0
    for (const { noteId } of scan.candidates) {
      const outcome = await enqueue(
        {
          requestId: uid(),
          kind: 'ingest',
          deduplication: 'note',
          note: { storageId, noteId },
          wikiIds: [wikiId],
          launch
        },
        actions.start,
        // The queue can outlive the dialog scope, so useTimeout does not apply.
        actions.wait ?? delay
      )
      counts[outcome]++
      sent.value++
    }
    plan.value = null
    actions.finished(counts)
  }

  /** The first call scans the folder. The next call sends the confirmed plan. */
  async function submit(input: ScanWikiIngestInput, choice: AgentStartChoice) {
    if (busy.value) return
    busy.value = true
    error.value = null
    try {
      if (plan.value) {
        await send(plan.value)
      } else {
        await scanFolder(input, choice)
      }
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      busy.value = false
    }
  }

  /** Drops a scan that no longer matches the form. */
  function reset() {
    if (!busy.value) plan.value = null
  }

  return { busy, error, plan, sent, submit, reset }
}

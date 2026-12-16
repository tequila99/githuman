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

interface QueueCounts {
  created: number
  rejected: number
  uncertain: number
}

async function enqueue(
  input: StartWikiIngestInput,
  start: (input: StartWikiIngestInput) => Promise<unknown>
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
  scanned: (result: WikiIngestScan) => void
  finished: (counts: QueueCounts) => void
}) {
  const busy = shallowRef(false)
  const error = shallowRef<string | null>(null)
  async function submit(input: ScanWikiIngestInput, choice: AgentStartChoice) {
    if (busy.value) return
    busy.value = true
    error.value = null
    const { storageId, wikiId } = input
    const launch = { ...choice }
    try {
      const scan = await actions.scan(input)
      actions.scanned(scan)
      if (!scan.candidates.length) return
      const counts: QueueCounts = { created: 0, rejected: 0, uncertain: 0 }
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
          actions.start
        )
        counts[outcome]++
      }
      actions.finished(counts)
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      busy.value = false
    }
  }
  return { busy, error, submit }
}

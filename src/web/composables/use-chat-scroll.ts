import { nextTick, watch, type Ref } from 'vue'
import type { ChatItem } from '@/utils/agent-chat'

// Allow a small gap when deciding whether to follow the feed.
const BOTTOM_THRESHOLD_PX = 24

export function useChatScroll({
  active,
  items,
  requestCount,
  scrollTo
}: {
  active: () => boolean
  items: () => readonly ChatItem[]
  requestCount: Readonly<Ref<number>>
  scrollTo: (top: number) => void
}) {
  // Hidden chats report incorrect sizes. Keep the last visible position.
  let atBottom = true
  let lastTop = 0

  function onScroll(info: {
    verticalPosition: number
    verticalSize: number
    verticalContainerSize: number
  }) {
    if (!active()) return
    // A resize can emit a scroll event without a change in position.
    if (info.verticalPosition === lastTop) {
      void followOutput()
      return
    }
    lastTop = info.verticalPosition
    atBottom =
      info.verticalPosition + info.verticalContainerSize >=
      info.verticalSize - BOTTOM_THRESHOLD_PX
  }

  async function followOutput() {
    if (!active() || !atBottom) return
    await nextTick()
    if (active() && atBottom) scrollTo(Number.MAX_SAFE_INTEGER)
  }

  function lastTextLength() {
    const item = items().at(-1)
    return item && 'text' in item ? item.text.length : 0
  }

  watch([() => items().length, requestCount, lastTextLength], followOutput)
  watch(
    () => items().findLast(item => item.kind === 'user')?.id,
    id => {
      if (!id || !active()) return
      // A new turn takes the user back to the bottom even when reading older messages.
      atBottom = true
      void followOutput()
    }
  )
  watch(
    active,
    visible => {
      if (visible) scrollTo(atBottom ? Number.MAX_SAFE_INTEGER : lastTop)
    },
    { flush: 'post' }
  )

  return { onScroll, followOutput }
}

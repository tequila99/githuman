import {
  onBeforeUnmount,
  onDeactivated,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter
} from 'vue'
import type { AgentCommand } from '@/api/types'
import { AGENT_POPUP_WIDTH, MAX_COMMAND_ROWS } from '@/constants/agent-popup'
import {
  caretAnchor,
  insertCommandText,
  textBeforeCaret,
  type EditorTrigger
} from '@/utils/mention-editor-dom'
import {
  commandInsertText,
  filterCommands,
  findSlashTrigger,
  isExactCommand
} from '@/utils/slash-command'

interface PopupState {
  items: AgentCommand[]
  active: number
  left: number
  bottom: number
}

/** The `/` list of the chat input: commands that the agent announced, filtered as the user types. */
export function useSlashAutocomplete(
  root: MaybeRefOrGetter<HTMLElement | null>,
  options: {
    disabled: MaybeRefOrGetter<boolean | undefined>
    commands: MaybeRefOrGetter<readonly AgentCommand[]>
    onChanged: () => void
  }
) {
  const popup = shallowRef<PopupState | null>(null)
  let trigger: EditorTrigger | null = null
  let query = ''
  function closePopup(): void {
    trigger = null
    query = ''
    popup.value = null
  }
  function updateTrigger(): void {
    const before = toValue(options.disabled)
      ? null
      : textBeforeCaret(toValue(root))
    const found = before ? findSlashTrigger(before.text) : null
    const start = before
      ? before.node.data.slice(0, before.offset).lastIndexOf('/')
      : -1
    const items = found
      ? filterCommands(toValue(options.commands), found.query, MAX_COMMAND_ROWS)
      : []
    // The slash can sit in an earlier node (after a line break): not handled.
    if (!before || !found || start < 0 || items.length === 0) {
      closePopup()
      return
    }
    trigger = {
      node: before.node,
      start,
      end: before.offset,
      text: before.node.data.slice(start, before.offset)
    }
    query = found.query
    popup.value = {
      items,
      // Keep the choice while the list narrows to the same command.
      active: Math.min(popup.value?.active ?? 0, items.length - 1),
      ...caretAnchor(toValue(root), AGENT_POPUP_WIDTH)
    }
  }
  function pick(index: number): void {
    const command = popup.value?.items[index]
    if (toValue(options.disabled) || !command || !trigger) {
      closePopup()
      return
    }
    const inserted = insertCommandText(
      toValue(root),
      trigger,
      commandInsertText(command)
    )
    closePopup()
    if (inserted) options.onChanged()
  }
  function handleKeydown(event: KeyboardEvent): boolean {
    const list = popup.value
    if (!list) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      popup.value = {
        ...list,
        active: (list.active + step + list.items.length) % list.items.length
      }
      return true
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      // The user typed the whole name: Enter sends the message.
      if (isExactCommand(list.items, query)) {
        closePopup()
        return false
      }
      event.preventDefault()
      pick(list.active)
      return true
    }
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      pick(list.active)
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      closePopup()
      return true
    }
    return false
  }
  watch(
    () => toValue(options.disabled),
    disabled => {
      if (disabled) closePopup()
    },
    { flush: 'sync' }
  )
  watch(() => toValue(root), closePopup, { flush: 'sync' })
  onBeforeUnmount(closePopup)
  onDeactivated(closePopup)
  return { popup, closePopup, updateTrigger, pick, handleKeydown }
}

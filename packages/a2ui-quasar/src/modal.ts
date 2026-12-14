export function trapModalFocus(layer: HTMLElement, close: () => void) {
  const previous = layer.ownerDocument.activeElement
  function focusable() {
    return [
      ...layer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]'
      )
    ]
  }
  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    if (event.key !== 'Tab') return
    const items = focusable()
    const index = items.findIndex(
      item => item === layer.ownerDocument.activeElement
    )
    event.preventDefault()
    const next = event.shiftKey
      ? index <= 0
        ? items.length - 1
        : index - 1
      : (index + 1) % items.length
    ;(items[next] ?? layer).focus()
  }
  layer.addEventListener('keydown', keydown)
  ;(focusable()[0] ?? layer).focus()
  return () => {
    layer.removeEventListener('keydown', keydown)
    if (
      previous instanceof layer.ownerDocument.defaultView!.HTMLElement &&
      previous.isConnected
    ) {
      previous.focus()
    }
  }
}

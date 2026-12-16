/**
 * Resolves after `ms` milliseconds. Use it in plain async code outside a component scope.
 * In a component, `useTimeout` of Quasar also clears the timer on unmount.
 */
export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  watch,
  type Ref
} from 'vue'
import type { QPageContainer } from 'quasar'
import { registerPageElement } from '@/utils/windows/window-elements'
import type { useWorkspaceCoordinator } from '@/composables/use-workspace-coordinator'

/**
 * In the narrow layout the agent pane or a window covers the page; all of them
 * stay mounted. This composable hides the covered part and moves the focus.
 */
export function useWorkspaceShell(
  workspace: ReturnType<typeof useWorkspaceCoordinator>,
  page: Readonly<Ref<QPageContainer | null>>
) {
  const pageHidden = computed(
    () =>
      workspace.narrow.value &&
      (workspace.pane.value === 'agent' || Boolean(workspace.window.value))
  )
  const agentShown = computed(
    () =>
      workspace.narrow.value &&
      workspace.pane.value === 'agent' &&
      !workspace.window.value
  )
  watch([workspace.pane, workspace.window], async () => {
    if (!workspace.narrow.value) return
    await nextTick()
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
    const target = workspace.window.value
      ? document.querySelector<HTMLElement>(
          `[data-window-id="${workspace.window.value}"]`
        )
      : workspace.pane.value === 'agent'
        ? document.getElementById('workspace-agent')
        : page.value?.$el
    target?.focus({ preventScroll: true })
  })
  let unregisterPage: (() => void) | undefined
  onMounted(() => {
    if (page.value) unregisterPage = registerPageElement(page.value.$el)
  })
  onUnmounted(() => unregisterPage?.())
  return { pageHidden, agentShown }
}

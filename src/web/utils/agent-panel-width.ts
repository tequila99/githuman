// The page must keep at least this much room next to the chat panel.
export const MIN_PAGE_WIDTH = 360
// Keep chat controls usable when the panel is narrowed.
export const MIN_PANEL_WIDTH = 320
// Limit chat width even when the window has more room.
export const MAX_PANEL_WIDTH = 1000

/**
 * The widest panel that keeps room for the page. A pinned main menu also
 * takes room from the page, so its width is subtracted.
 */
export function agentPanelMaxWidth(
  screenWidth: number,
  menuWidth: number
): number {
  return Math.max(
    MIN_PANEL_WIDTH,
    Math.min(MAX_PANEL_WIDTH, screenWidth - menuWidth - MIN_PAGE_WIDTH)
  )
}

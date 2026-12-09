import { MAIN_MENU_MIN_GAP, MAIN_MENU_WIDTH } from '@/constants/main-menu'

/** A phone can be narrower than the menu, so the menu shrinks to keep a strip of the page. */
export function mainMenuWidth(screenWidth: number): number {
  return Math.min(MAIN_MENU_WIDTH, screenWidth - MAIN_MENU_MIN_GAP)
}

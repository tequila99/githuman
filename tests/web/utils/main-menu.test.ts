import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_MENU_MIN_GAP, MAIN_MENU_WIDTH } from '@/constants/main-menu'
import { mainMenuWidth } from '@/utils/main-menu'

test('mainMenuWidth keeps the full width on a wide screen', () => {
  assert.equal(mainMenuWidth(1920), MAIN_MENU_WIDTH)
  assert.equal(
    mainMenuWidth(MAIN_MENU_WIDTH + MAIN_MENU_MIN_GAP),
    MAIN_MENU_WIDTH
  )
})

test('mainMenuWidth keeps a strip of the page on a narrow phone', () => {
  assert.equal(mainMenuWidth(320), 320 - MAIN_MENU_MIN_GAP)
})

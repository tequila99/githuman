import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_PANEL_WIDTH,
  MIN_PAGE_WIDTH,
  MIN_PANEL_WIDTH,
  agentPanelMaxWidth
} from '@/utils/agent-panel-width'

test('agentPanelMaxWidth keeps room for the page next to a pinned menu', () => {
  assert.equal(agentPanelMaxWidth(1500, 360), 1500 - 360 - MIN_PAGE_WIDTH)
  assert.equal(agentPanelMaxWidth(1200, 0), 1200 - MIN_PAGE_WIDTH)
})

test('agentPanelMaxWidth stays between the panel limits', () => {
  assert.equal(agentPanelMaxWidth(3000, 0), MAX_PANEL_WIDTH)
  assert.equal(agentPanelMaxWidth(1000, 360), MIN_PANEL_WIDTH)
})

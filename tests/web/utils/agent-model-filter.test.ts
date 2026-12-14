import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SUBSCRIPTION_MODEL_NAME_MARKER,
  isSubscriptionModel,
  subscriptionModelChoices
} from '@/utils/agent-model-filter'

test('the subscription filter recognizes the name marker', () => {
  assert.equal(SUBSCRIPTION_MODEL_NAME_MARKER, 'OpenCode Go')
  assert.equal(
    isSubscriptionModel({ name: 'OpenCode Go / DeepSeek V4.1 Flash 1017' }),
    true
  )
  assert.equal(
    isSubscriptionModel({ name: 'OpenCode Go / Claude Sonnet 4.6' }),
    true
  )
  assert.equal(isSubscriptionModel({ name: 'Ollama / Gemma 4' }), false)
})

test('the marker anywhere in the name makes a subscription model', () => {
  // Issue #234 defines the subscription by the name substring, not by a
  // name prefix. The marker in the middle of the name also counts.
  assert.equal(
    isSubscriptionModel({ name: 'OpenRouter / OpenCode Go Probe' }),
    true
  )
})

test('the value prefix does not decide the subscription filter', () => {
  const prefixedPersonal = {
    value: 'opencode/claude-sonnet-4-6',
    name: 'Anthropic / Claude Sonnet 4.6'
  }
  const unprefixedSubscription = {
    value: 'openrouter/anthropic/claude',
    name: 'OpenCode Go / Claude Sonnet 4.6'
  }
  assert.equal(isSubscriptionModel(prefixedPersonal), false)
  assert.equal(isSubscriptionModel(unprefixedSubscription), true)
})

test('the filter keeps the order of the subscription models', () => {
  const choices = [
    { value: 'openrouter/a', name: 'OpenRouter / A' },
    { value: 'opencode/b', name: 'OpenCode Go / B' },
    { value: 'ollama/c', name: 'Ollama / C' },
    { value: 'opencode/d', name: 'OpenCode Go / D' }
  ]
  assert.deepEqual(
    subscriptionModelChoices(choices).map(choice => choice.value),
    ['opencode/b', 'opencode/d']
  )
  assert.deepEqual(subscriptionModelChoices([]), [])
})

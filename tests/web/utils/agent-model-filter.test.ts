import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SUBSCRIPTION_MODEL_PREFIX,
  isSubscriptionModel,
  subscriptionModelChoices
} from '@/utils/agent-model-filter'

test('the subscription filter recognizes only the OpenCode provider', () => {
  assert.equal(SUBSCRIPTION_MODEL_PREFIX, 'opencode/')
  assert.equal(
    isSubscriptionModel({ value: 'opencode/claude-sonnet-4-6' }),
    true
  )
  assert.equal(
    isSubscriptionModel({ value: 'openrouter/anthropic/claude' }),
    false
  )
  assert.equal(isSubscriptionModel({ value: 'ollama/gemma4:e4b' }), false)
  assert.equal(isSubscriptionModel({ value: 'opencode' }), false)
})

test('the display name does not decide the subscription filter', () => {
  const namedPersonal = {
    value: 'openrouter/personal-assistant',
    name: 'Personal / OpenRouter / Assistant'
  }
  const unnamedSubscription = {
    value: 'opencode/claude-sonnet-4-6',
    name: 'OpenCode / Claude Sonnet 4.6'
  }
  assert.equal(isSubscriptionModel(namedPersonal), false)
  assert.equal(isSubscriptionModel(unnamedSubscription), true)
})

test('the filter keeps the order of the subscription models', () => {
  const choices = [
    { value: 'openrouter/a', name: 'OpenRouter / A' },
    { value: 'opencode/b', name: 'Personal / OpenCode / B' },
    { value: 'ollama/c', name: 'Ollama / C' },
    { value: 'opencode/d', name: 'Personal / OpenCode / D' }
  ]
  assert.deepEqual(
    subscriptionModelChoices(choices).map(choice => choice.value),
    ['opencode/b', 'opencode/d']
  )
  assert.deepEqual(subscriptionModelChoices([]), [])
})

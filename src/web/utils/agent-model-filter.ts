// Marker in the display name of OpenCode subscription models, e.g.
// "OpenCode Go / DeepSeek V4.1 Flash 1017". The value prefix alone does not
// mean a subscription: personal models also use the opencode/ prefix.
export const SUBSCRIPTION_MODEL_NAME_MARKER = 'OpenCode Go'

export function isSubscriptionModel(choice: { name: string }): boolean {
  return choice.name.includes(SUBSCRIPTION_MODEL_NAME_MARKER)
}

export function subscriptionModelChoices<T extends { name: string }>(
  choices: readonly T[]
): T[] {
  return choices.filter(isSubscriptionModel)
}

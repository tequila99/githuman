// Provider prefix of the OpenCode subscription models. The display name is user-specific.
export const SUBSCRIPTION_MODEL_PREFIX = 'opencode/'

export function isSubscriptionModel(choice: { value: string }): boolean {
  return choice.value.startsWith(SUBSCRIPTION_MODEL_PREFIX)
}

export function subscriptionModelChoices<T extends { value: string }>(
  choices: readonly T[]
): T[] {
  return choices.filter(isSubscriptionModel)
}

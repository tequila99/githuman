import type {
  JournalModelUsage,
  JournalUsage
} from '../../../shared/task-journal/types.ts'
import type {
  AgentChatEvent,
  AgentTurnUsage
} from '../../../shared/agents/types.ts'
import { isFiniteNumber } from '../../../shared/utils/guards.ts'

// Remove subtraction noise without rounding small charges to zero.
const COST_SIGNIFICANT_DIGITS = 15
// Other values cannot be formatted as money and can hide a broken adapter.
const CURRENCY_PATTERN = /^[A-Z]{3}$/

type UsageEvent = Extract<AgentChatEvent, { type: 'usage' }>

/**
 * Turns the running session cost of one agent process into the cost of each
 * turn. A report that arrives between turns belongs to the next turn.
 */
export class TurnUsageMeter {
  /** Session cost that earlier turns already include. */
  #counted: { total: number; currency: string } | undefined
  #cost: { total: number; currency: string } | undefined
  #context: { used: number; size: number } | undefined

  observe(event: UsageEvent): void {
    if (isCount(event.used) && isCount(event.size) && event.size > 0) {
      this.#context = { used: event.used, size: event.size }
    }
    if (
      isFiniteNumber(event.cost) &&
      event.cost >= 0 &&
      typeof event.currency === 'string' &&
      CURRENCY_PATTERN.test(event.currency)
    ) {
      // The new counter can exceed the old baseline again before the turn ends.
      const previous = this.#counted
      if (
        previous &&
        (previous.currency !== event.currency || event.cost < previous.total)
      ) {
        this.#counted = undefined
      }
      this.#cost = { total: event.cost, currency: event.currency }
    }
  }

  /** Closes a turn. Undefined means that the agent reported nothing. */
  finish(
    tokens: AgentTurnUsage | undefined,
    byModel: JournalModelUsage[] | undefined
  ): JournalUsage | undefined {
    const cost = this.#cost
    const context = this.#context
    this.#cost = undefined
    this.#context = undefined
    if (!tokens && !byModel && !cost && !context) return undefined
    return {
      ...(tokens ? { tokens } : {}),
      ...(byModel ? { byModel } : {}),
      ...(cost ? { cost: this.#charge(cost) } : {}),
      ...(context ? { context } : {})
    }
  }

  /** A new agent process counts its cost from zero. */
  reset(): void {
    this.#counted = undefined
    this.#cost = undefined
    this.#context = undefined
  }

  #charge(cost: { total: number; currency: string }) {
    const base = this.#counted?.total ?? 0
    this.#counted = cost
    const delta = cost.total - base
    const rounded = Number(delta.toPrecision(COST_SIGNIFICANT_DIGITS))
    return {
      amount: base > 0 && Number.isFinite(rounded) ? rounded : delta,
      sessionTotal: cost.total,
      currency: cost.currency
    }
  }
}

function isCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

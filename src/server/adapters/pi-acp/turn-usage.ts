import type { AgentTurnUsage } from '../../../shared/agents/types.ts'
import { isFiniteNumber, isRecord } from '../../../shared/utils/guards.ts'
import { readTurnUsage } from '../agents/turn-usage.ts'

export class PiTurnUsage {
  #responses = new Set<string>()
  #sum?: AgentTurnUsage
  #incomplete = false
  #cost: number | undefined
  #costIncomplete = false
  #contextTokens: number | undefined

  add(message: Record<string, unknown>): void {
    if (message.role !== 'assistant') return
    if (typeof message.responseId === 'string') {
      if (this.#responses.has(message.responseId)) return
      this.#responses.add(message.responseId)
    }
    const raw = message.usage
    // Pi writes zeros for a stopped call, but its real usage is unknown.
    // The finished calls of the turn keep their counters.
    if (
      (message.stopReason === 'aborted' || message.stopReason === 'error') &&
      isRecord(raw) &&
      raw.totalTokens === 0
    ) {
      return
    }
    this.#addCost(isRecord(raw) ? raw.cost : undefined)
    const usage = isRecord(raw)
      ? readTurnUsage({
          totalTokens: raw.totalTokens,
          inputTokens: raw.input,
          outputTokens: raw.output,
          cachedReadTokens: raw.cacheRead,
          cachedWriteTokens: raw.cacheWrite,
          thoughtTokens: raw.reasoning
        })
      : undefined
    if (!usage) {
      this.#incomplete = true
      return
    }
    // The last model call holds the whole context. A stopped call can report zeros.
    if (usage.totalTokens > 0) this.#contextTokens = usage.totalTokens
    if (!this.#sum) {
      this.#sum = usage
      return
    }
    const previous = this.#sum
    this.#sum = readTurnUsage({
      totalTokens: previous.totalTokens + usage.totalTokens,
      inputTokens: previous.inputTokens + usage.inputTokens,
      outputTokens: previous.outputTokens + usage.outputTokens,
      cachedReadTokens: this.addKnown(
        previous.cachedReadTokens,
        usage.cachedReadTokens
      ),
      cachedWriteTokens: this.addKnown(
        previous.cachedWriteTokens,
        usage.cachedWriteTokens
      ),
      thoughtTokens: this.addKnown(previous.thoughtTokens, usage.thoughtTokens)
    })
    if (!this.#sum) this.#incomplete = true
  }

  result(): AgentTurnUsage | undefined {
    return this.#incomplete || !this.#sum ? undefined : { ...this.#sum }
  }

  /** Turn cost from the pi price catalog, or undefined when a call has no cost. */
  get cost(): number | undefined {
    return this.#costIncomplete ? undefined : this.#cost
  }

  get contextTokens(): number | undefined {
    return this.#contextTokens
  }

  #addCost(cost: unknown): void {
    const total = isRecord(cost) ? cost.total : undefined
    if (!isFiniteNumber(total) || total < 0) {
      this.#costIncomplete = true
      return
    }
    this.#cost = (this.#cost ?? 0) + total
  }

  private addKnown(
    a: number | undefined,
    b: number | undefined
  ): number | undefined {
    return a === undefined || b === undefined ? undefined : a + b
  }
}

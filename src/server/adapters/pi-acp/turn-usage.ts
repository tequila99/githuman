import type { AgentTurnUsage } from '../../../shared/agents/types.ts'
import { isRecord } from '../../../shared/utils/guards.ts'
import { readTurnUsage } from '../agents/turn-usage.ts'

export class PiTurnUsage {
  #responses = new Set<string>()
  #sum?: AgentTurnUsage
  #incomplete = false

  add(message: Record<string, unknown>): void {
    if (message.role !== 'assistant') return
    if (typeof message.responseId === 'string') {
      if (this.#responses.has(message.responseId)) return
      this.#responses.add(message.responseId)
    }
    const raw = message.usage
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

  private addKnown(
    a: number | undefined,
    b: number | undefined
  ): number | undefined {
    return a === undefined || b === undefined ? undefined : a + b
  }
}

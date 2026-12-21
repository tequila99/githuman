import type { AgentCommand } from '@/api/types'

/**
 * Logic of the chat input's `/` slash commands, free of the DOM so it is
 * testable. A command is plain text of the message: the agent runs it.
 */

export interface SlashTrigger {
  /** What has been typed after the `/`. */
  query: string
}

/**
 * A command starts at a `/` that opens the message, after white space only.
 * Gets the text from the start of the editor up to the caret, so a chip, an
 * argument or a path (`/etc/x`, `a /b`) before the caret is not a command.
 * `@` ends the match: `/@x` is a mention.
 */
export function findSlashTrigger(textBeforeCaret: string): SlashTrigger | null {
  const match = /^\s*\/([^\s/@]*)$/.exec(textBeforeCaret)
  return match ? { query: match[1] ?? '' } : null
}

/**
 * The commands that match `query`, best first: name prefix, name part,
 * description part. Case does not matter.
 */
export function filterCommands(
  commands: readonly AgentCommand[],
  query: string,
  limit: number
): AgentCommand[] {
  const needle = query.toLowerCase()
  if (needle === '') return commands.slice(0, limit)
  const prefix: AgentCommand[] = []
  const inName: AgentCommand[] = []
  const inDescription: AgentCommand[] = []
  for (const command of commands) {
    const name = command.name.toLowerCase()
    if (name.startsWith(needle)) {
      prefix.push(command)
    } else if (name.includes(needle)) {
      inName.push(command)
    } else if (command.description.toLowerCase().includes(needle)) {
      inDescription.push(command)
    }
  }
  return [...prefix, ...inName, ...inDescription].slice(0, limit)
}

/**
 * True when `query` is the whole name of a command: the user typed it out, so Enter should send.
 * Case matters: agents compare the name with case, so `/Review` would not run `review`.
 */
export function isExactCommand(
  commands: readonly AgentCommand[],
  query: string
): boolean {
  return query !== '' && commands.some(c => c.name === query)
}

/** The text that replaces the typed `/query`: the name and a blank for the arguments. */
export function commandInsertText(command: AgentCommand): string {
  return `/${command.name} `
}

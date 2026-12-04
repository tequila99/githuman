import type { AgentTemplateRole } from '@/api/types'

/** The i18n key of the label of each template role. The shared layer knows no UI text. */
export const ROLE_LABELS = {
  DEFAULT_VALIDATOR: 'agent.templates.defaultValidator',
  DEFAULT_LIBRARIAN: 'agent.templates.defaultLibrarian'
} as const satisfies Record<AgentTemplateRole, string>

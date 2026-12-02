import { ArtifactInputError } from '../errors/artifacts.ts'

/**
 * Finds the first rule that a preset or template choice breaks.
 * Callers keep their own error classes and texts.
 */
export function agentStartChoiceIssue(input: {
  presetId?: string
  templateId?: string
  templateRevision?: number
}): 'exclusive' | 'missingRevision' | 'missingTemplate' | undefined {
  if ((input.presetId === undefined) === (input.templateId === undefined)) {
    return 'exclusive'
  }
  if (input.templateId !== undefined && input.templateRevision === undefined) {
    return 'missingRevision'
  }
  if (input.templateId === undefined && input.templateRevision !== undefined) {
    return 'missingTemplate'
  }
  return undefined
}

/** Artifact services report both template rules with one message. */
export function assertArtifactStartChoice(input: {
  presetId?: string
  templateId?: string
  templateRevision?: number
}): void {
  const issue = agentStartChoiceIssue(input)
  if (issue === 'exclusive') {
    throw new ArtifactInputError('Give either presetId or templateId.')
  }
  if (issue) {
    throw new ArtifactInputError('templateId and templateRevision go together.')
  }
}

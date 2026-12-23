import type { ArtifactActionInspection } from '@/api/types'

type ArtifactActionPhase = ArtifactActionInspection['phase']

/** The store fields that decide which action the user may start. */
export interface ArtifactActionFlags {
  confirmed: boolean
  stale: boolean
  loading: boolean
  busy: boolean
  expired: boolean
}

export interface ArtifactActionAvailability {
  canApprove: boolean
  canExecute: boolean
  grantedToAgent: boolean
}

const NONE: ArtifactActionAvailability = {
  canApprove: false,
  canExecute: false,
  grantedToAgent: false
}

function fresh(flags: ArtifactActionFlags, phase: ArtifactActionPhase) {
  return (inspection: ArtifactActionInspection) =>
    inspection.phase === phase &&
    inspection.ready &&
    !flags.stale &&
    !flags.loading &&
    !flags.busy &&
    !flags.expired
}

/** The agent gets the grant, never the browser (ADR 0116). */
export function actionAvailability(
  flags: ArtifactActionFlags | null,
  inspection: ArtifactActionInspection | null
): ArtifactActionAvailability {
  if (!flags || !inspection) return NONE
  return {
    canApprove: flags.confirmed && fresh(flags, 'pending')(inspection),
    canExecute: inspection.canExecute && fresh(flags, 'authorized')(inspection),
    grantedToAgent: inspection.phase === 'authorized' && !inspection.canExecute
  }
}

/** The store fields that make a read of an action trustworthy. */
export interface ArtifactActionReadFlags {
  stale: boolean
  loading: boolean
}

/** Refusal of an action that is stale, expired or blocked. */
export class ArtifactActionNotReadyError extends Error {
  constructor() {
    super('The action is stale, expired or blocked. Refresh its scope.')
  }
}

/** The inspection when it allows the next step of `phase`; otherwise throws. */
export function assertActionReady(
  flags: ArtifactActionReadFlags,
  inspection: ArtifactActionInspection | null,
  phase: 'pending' | 'authorized',
  now: number
): ArtifactActionInspection {
  if (
    !inspection ||
    flags.stale ||
    flags.loading ||
    !inspection.ready ||
    inspection.phase !== phase ||
    inspection.pending.expiresAt <= now
  ) {
    throw new ArtifactActionNotReadyError()
  }
  return inspection
}

/**
 * Fingerprint of what the user sees and decides on. A decision that carries an
 * older signature is refused: the scope changed after the user read it.
 */
export function inspectionSignature(
  inspection: ArtifactActionInspection
): string {
  return JSON.stringify([
    inspection.pending.id,
    inspection.pending.actionDigest,
    inspection.pending.manifestDigest,
    inspection.proposal?.changeDigest ?? null,
    inspection.proposal?.version ?? null,
    inspection.preview?.changeDigest ?? null,
    inspection.validation?.report?.verdict ??
      inspection.validation?.state ??
      null,
    inspection.ready,
    inspection.phase,
    inspection.pending.expiresAt
  ])
}

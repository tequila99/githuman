import { shallowReactive, shallowRef, ref } from 'vue'
import { defineStore } from 'pinia'
import { artifactActionsApi as api } from '@/api/artifact-actions'
import { ApiRequestError } from '@/api/client'
import { singleFlight } from '@/utils/single-flight'
import { errorMessage } from '@/utils/error-message'
import {
  assertActionReady,
  inspectionSignature
} from '@/utils/artifact-action-state'
import { requestAttempt, type RequestAttempt } from '@/utils/request-attempt'
import type {
  ArtifactActionInspection,
  ArtifactActionList,
  ArtifactActionListItem
} from '@/api/types'

/** Outcome of the selected action that the pending list can no longer show. */
export type ArtifactActionOutcome = 'granted' | 'applied' | 'revoked' | null

/** Result of a decision made in a chat card; the pending list no longer shows it. */
export interface ArtifactActionDecision {
  sessionId: string
  kind: 'granted' | 'rejected'
  /** Unix milliseconds until the card shows the result. */
  shownUntil: number
}

/** What a chat card shows of one request: the read scope and its signature. */
export interface ArtifactActionDetail {
  inspection: ArtifactActionInspection | null
  signature: string | null
  loading: boolean
  error: string | null
  /** HTTP status of a failed read, when the server answered. */
  status: number | null
}

// How long a chat card keeps the result of a decision.
export const DECISION_SHOWN_MS = 8000

/** The request changed after the user read it. */
export class ArtifactActionChangedError extends Error {
  constructor() {
    super('The action changed after it was shown.')
  }
}

export function createArtifactActions(
  storeId: string,
  now: () => number = Date.now
) {
  const state = shallowReactive<{
    items: ArtifactActionListItem[]
    selectedId: string | null
    inspection: ArtifactActionInspection | null
    loading: boolean
    listLoading: boolean
    stale: boolean
    busy: boolean
    error: string | null
    listError: string | null
    // The grant exists, but reading the result back failed.
    refreshError: string | null
    confirmed: boolean
    outcome: ArtifactActionOutcome
    // The selected action ended: expired, revoked by a session close, or lost on restart.
    unavailable: boolean
    expired: boolean
  }>({
    items: [],
    selectedId: null,
    inspection: null,
    loading: false,
    listLoading: false,
    stale: true,
    busy: false,
    error: null,
    listError: null,
    refreshError: null,
    confirmed: false,
    outcome: null,
    unavailable: false,
    expired: false
  })
  // Chat cards read requests by ID; they never touch the selection of the dialog.
  const details = shallowReactive<Record<string, ArtifactActionDetail>>({})
  const decisions = shallowReactive<Record<string, ArtifactActionDecision>>({})
  const busyIds = shallowReactive<Record<string, boolean>>({})
  const watchers = new Map<string, number>()
  const detailControllers = new Map<string, AbortController>()
  const detailGenerations = new Map<string, number>()
  const approvals = new Map<string, RequestAttempt>()
  const commits = new Map<string, RequestAttempt>()
  // Counts start/stop cycles: an answer from an older cycle never lands.
  let lifetime = 0
  let generation = 0
  let listGeneration = 0
  let active = true
  let controller: AbortController | null = null
  let listController: AbortController | null = null
  // The server announces a revoke before it answers the request: reading the request then fails with 404.
  let revoking: string | null = null
  const revokingIds = new Set<string>()

  function reset() {
    state.confirmed = false
    state.stale = true
  }
  const refresh = singleFlight(async () => {
    const id = state.selectedId
    if (!active || !id || id === revoking || state.outcome === 'revoked') return
    const current = ++generation
    const cycle = lifetime
    controller?.abort()
    const request = new AbortController()
    controller = request
    state.loading = true
    state.error = null
    try {
      const result = await api.inspect(id, request.signal)
      if (!active || current !== generation || cycle !== lifetime) return
      if (result.storeId !== storeId || result.pending.id !== id) {
        throw new Error('Action inspection identity changed.')
      }
      const before = state.inspection
      if (!before || JSON.stringify(before) !== JSON.stringify(result)) {
        state.confirmed = false
      }
      state.inspection = result
      state.unavailable = false
      state.stale = false
      state.expired = result.pending.expiresAt <= now()
    } catch (error) {
      if (active && current === generation && cycle === lifetime) {
        // A missing action is final; a transport failure may recover on retry.
        if (error instanceof ApiRequestError && error.status === 404) {
          state.unavailable = true
        }
        state.error = errorMessage(error)
        reset()
      }
    } finally {
      if (current === generation) state.loading = false
    }
  })
  /** Reads one request for its chat card; the newest read of an ID wins. */
  const detailFlights = new Map<string, () => Promise<void>>()
  function loadDetail(id: string): Promise<void> {
    let flight = detailFlights.get(id)
    if (!flight) {
      flight = singleFlight(async () => {
        await readDetail(id)
      })
      detailFlights.set(id, flight)
    }
    return flight()
  }
  async function readDetail(id: string): Promise<ArtifactActionDetail | null> {
    if (!active) return null
    const current = (detailGenerations.get(id) ?? 0) + 1
    detailGenerations.set(id, current)
    const cycle = lifetime
    detailControllers.get(id)?.abort()
    const request = new AbortController()
    detailControllers.set(id, request)
    const before = details[id]
    details[id] = {
      inspection: before?.inspection ?? null,
      signature: before?.signature ?? null,
      loading: true,
      error: null,
      status: null
    }
    try {
      const result = await api.inspect(id, request.signal)
      if (
        !active ||
        cycle !== lifetime ||
        current !== detailGenerations.get(id)
      ) {
        return null
      }
      if (result.storeId !== storeId || result.pending.id !== id) {
        throw new Error('Action inspection identity changed.')
      }
      const read = {
        inspection: result,
        signature: inspectionSignature(result),
        loading: false,
        error: null,
        status: null
      }
      details[id] = read
      return read
    } catch (error) {
      if (
        active &&
        cycle === lifetime &&
        current === detailGenerations.get(id)
      ) {
        // A missing request has no scope any more; a failed read keeps the last one.
        const missing = error instanceof ApiRequestError && error.status === 404
        const failed = {
          inspection: missing ? null : (before?.inspection ?? null),
          signature: missing ? null : (before?.signature ?? null),
          loading: false,
          error: errorMessage(error),
          status: error instanceof ApiRequestError ? error.status : null
        }
        details[id] = failed
        return failed
      }
    }
    return null
  }
  /** A chat card shows this request: keep its detail read and current. */
  function watchDetail(id: string) {
    const before = watchers.get(id) ?? 0
    watchers.set(id, before + 1)
    // The first watcher rereads: an unwatched detail was not kept current.
    if (before === 0 || !details[id] || details[id].error) void loadDetail(id)
  }
  function unwatchDetail(id: string) {
    const left = (watchers.get(id) ?? 0) - 1
    if (left > 0) {
      watchers.set(id, left)
      return
    }
    watchers.delete(id)
  }
  function dropDetail(id: string) {
    detailControllers.get(id)?.abort()
    detailControllers.delete(id)
    detailGenerations.delete(id)
    detailFlights.delete(id)
    delete details[id]
  }
  /** Rereads a detail when the list item or its expiry changed, or its first read failed. */
  function syncDetails(items: ArtifactActionListItem[]) {
    const known = new Set(items.map(item => item.id))
    for (const id of Object.keys(details)) {
      if (!known.has(id)) dropDetail(id)
    }
    for (const item of items) {
      const detail = details[item.id]
      // A failed first read leaves no card; retry on each list read.
      if (detail?.error && !detail.inspection) {
        if (watchers.has(item.id)) void loadDetail(item.id)
        continue
      }
      const shown = detail?.inspection?.pending
      if (
        shown &&
        (shown.actionDigest !== item.actionDigest ||
          shown.manifestDigest !== item.manifestDigest ||
          shown.expiresAt !== item.expiresAt)
      ) {
        if (watchers.has(item.id)) void loadDetail(item.id)
      }
    }
  }
  function applyList(result: ArtifactActionList) {
    if (result.storeId !== storeId) {
      throw new Error('Actions belong to another artifact store.')
    }
    if (
      state.inspection?.phase === 'pending' &&
      !result.items.some(item => item.id === state.selectedId)
    ) {
      reset()
      void refresh()
    }
    state.items = result.items
    state.listError = null
    syncDetails(result.items)
  }
  const list = singleFlight(async () => {
    if (!active) return
    const current = ++listGeneration
    const cycle = lifetime
    listController?.abort()
    const request = new AbortController()
    listController = request
    state.listLoading = true
    try {
      const result = await api.list(request.signal)
      if (!active || current !== listGeneration || cycle !== lifetime) return
      applyList(result)
    } catch (error) {
      if (active && current === listGeneration && cycle === lifetime) {
        state.listError = errorMessage(error)
      }
    } finally {
      if (current === listGeneration) state.listLoading = false
    }
  })
  function select(id: string | null) {
    ++generation
    controller?.abort()
    state.selectedId = id
    state.inspection = null
    state.outcome = null
    state.unavailable = false
    state.expired = false
    state.error = null
    state.refreshError = null
    state.confirmed = false
    state.stale = true
    state.loading = false
    return id ? refresh() : Promise.resolve()
  }
  function invalidate() {
    ++generation
    controller?.abort()
    reset()
    return Promise.all([list(), refresh()])
  }
  /**
   * The nearest future expiry of the queue or the selected action, for one timer.
   * A past expiry is skipped: a fast client clock would else restart the refetch at once.
   */
  function nextExpiry(): number | null {
    const current = now()
    const times = state.items
      .map(item => item.expiresAt)
      .filter(at => at > current)
    if (state.inspection && state.inspection.pending.expiresAt > current) {
      times.push(state.inspection.pending.expiresAt)
    }
    return times.length ? Math.min(...times) : null
  }
  /** Drops confirmation at once when the selected scope has expired. */
  function expire() {
    const value = state.inspection
    if (value && value.pending.expiresAt <= now()) {
      state.expired = true
      reset()
    }
  }
  /** The checkbox of the shown scope; the dialog never writes the state itself. */
  function confirm(value: boolean) {
    state.confirmed = value
  }
  function checkedInspection(phase: 'pending' | 'authorized') {
    return assertActionReady(state, state.inspection, phase, now())
  }
  async function approve() {
    if (state.busy) return
    const value = checkedInspection('pending')
    if (!state.confirmed) {
      throw new Error('Review and explicitly confirm this exact scope.')
    }
    const id = value.pending.id
    const cycle = lifetime
    const attempt = requestAttempt(approvals.get(id) ?? null, value.pending)
    approvals.set(id, attempt)
    state.busy = true
    state.error = null
    state.refreshError = null
    try {
      await api.approve(id, attempt.requestId)
    } catch (error) {
      // The answer may be lost after the server wrote the grant: the phase decides.
      if (cycle === lifetime && state.selectedId === id) {
        state.error = errorMessage(error)
        reset()
      }
      state.busy = false
      throw error
    }
    try {
      if (cycle === lifetime && state.selectedId === id) {
        state.outcome = 'granted'
        reset()
      }
      await Promise.all([list(), refresh()])
      // refresh keeps its failure in `error`; the grant exists, so move it aside.
      if (state.error) {
        state.refreshError = state.error
        state.error = null
      }
    } catch (error) {
      // The grant exists. Do not present this as a failed approval.
      state.refreshError = errorMessage(error)
    } finally {
      state.busy = false
    }
  }
  async function execute() {
    if (state.busy) return
    const value = checkedInspection('authorized')
    if (!value.canExecute || !value.authorizationId) {
      throw new Error('Only the requesting session can apply this action.')
    }
    const id = value.pending.id
    const cycle = lifetime
    const action = value.pending.action
    const attempt = requestAttempt(commits.get(id) ?? null, {
      action,
      authorizationId: value.authorizationId
    })
    commits.set(id, attempt)
    state.busy = true
    state.error = null
    try {
      await api.commit(action.changeSetId, {
        version: action.version,
        validationId: action.validationId,
        authorizationId: value.authorizationId,
        requestId: attempt.requestId
      })
      // The server consumed the grant: the user keeps seeing the result even
      // when reading the action back fails.
      if (cycle === lifetime && state.selectedId === id) {
        state.outcome = 'applied'
      }
      await Promise.all([list(), refresh()])
    } catch (error) {
      state.error = errorMessage(error)
      reset()
      throw error
    } finally {
      state.busy = false
    }
  }
  async function revoke() {
    const id = state.selectedId
    if (!id || state.busy) return
    const cycle = lifetime
    state.busy = true
    state.error = null
    revoking = id
    try {
      await api.revoke(id)
      if (cycle === lifetime && state.selectedId === id) {
        // Keep the card: the user sees the end result and leaves by choice.
        state.outcome = 'revoked'
        state.confirmed = false
        state.stale = true
        state.inspection = null
      }
      await list()
    } catch (error) {
      state.error = errorMessage(error)
      throw error
    } finally {
      revoking = null
      state.busy = false
    }
  }
  function finish(
    id: string,
    sessionId: string,
    kind: ArtifactActionDecision['kind']
  ) {
    decisions[id] = { sessionId, kind, shownUntil: now() + DECISION_SHOWN_MS }
  }
  /** Drops decisions whose time to show is over. */
  function pruneDecisions() {
    const current = now()
    for (const id of Object.keys(decisions)) {
      if (decisions[id]!.shownUntil <= current) delete decisions[id]
    }
  }
  /** The nearest end of a shown decision, for the one timer of the owner. */
  function nextDecisionEnd(): number | null {
    const times = Object.values(decisions).map(item => item.shownUntil)
    return times.length ? Math.min(...times) : null
  }
  /**
   * Decides one request from a chat card. The decision binds to the signature
   * that the user saw: a changed scope refuses it before any write.
   */
  async function decide(
    id: string,
    kind: 'approve' | 'reject',
    shownSignature: string
  ) {
    if (busyIds[id]) return
    const cycle = lifetime
    busyIds[id] = true
    try {
      // A newer read may supersede ours; the decision needs the answer of a read of its own.
      let detail = await readDetail(id)
      if (!detail) detail = await readDetail(id)
      if (cycle !== lifetime || !detail?.inspection || detail.error) {
        if (detail?.status) {
          throw new ApiRequestError(detail.error ?? '', detail.status)
        }
        throw new Error(detail?.error ?? 'The action is not available.')
      }
      const value = assertActionReady(
        { stale: false, loading: false },
        detail.inspection,
        'pending',
        now()
      )
      if (detail.signature !== shownSignature) {
        throw new ArtifactActionChangedError()
      }
      if (kind === 'approve') {
        const attempt = requestAttempt(approvals.get(id) ?? null, value.pending)
        approvals.set(id, attempt)
        revokingIds.delete(id)
        await api.approve(id, attempt.requestId)
        if (cycle === lifetime) finish(id, value.pending.sessionId, 'granted')
      } else {
        revokingIds.add(id)
        await api.revoke(id)
        if (cycle === lifetime) finish(id, value.pending.sessionId, 'rejected')
      }
      await list()
    } finally {
      revokingIds.delete(id)
      delete busyIds[id]
    }
  }
  /**
   * Applies an announced state of a request. An end without a commit needs no
   * read; any other change rereads the queue and the selected request.
   */
  function applyLifecycle(id: string, phase: string) {
    const listed = state.items.some(item => item.id === id)
    const selected = state.selectedId === id
    if (phase === 'revoked' || phase === 'expired') {
      if (details[id] && !revokingIds.has(id)) dropDetail(id)
      if (listed) {
        state.items = state.items.filter(item => item.id !== id)
      }
      // The own revoke sets its outcome itself, and the server confirms it later.
      if (selected && id !== revoking && state.outcome === null) {
        state.unavailable = phase === 'revoked'
        state.expired = phase === 'expired'
        reset()
      }
      return
    }
    if (watchers.has(id)) void loadDetail(id)
    if (phase === 'pending' || listed || selected) {
      void invalidate()
    }
  }
  /** Takes the list that the bootstrap already read, or reads it again. */
  function start(initial?: ArtifactActionList) {
    ++lifetime
    active = true
    if (initial) {
      try {
        applyList(initial)
      } catch (error) {
        state.listError = errorMessage(error)
      }
      return Promise.resolve()
    }
    return list()
  }
  function stop() {
    ++lifetime
    active = false
    ++generation
    ++listGeneration
    controller?.abort()
    listController?.abort()
    for (const request of detailControllers.values()) request.abort()
    detailControllers.clear()
    detailGenerations.clear()
    detailFlights.clear()
    for (const id of Object.keys(details)) delete details[id]
    for (const id of Object.keys(decisions)) delete decisions[id]
    reset()
    state.loading = false
    state.listLoading = false
  }
  return {
    storeId,
    state,
    details,
    decisions,
    busyIds,
    loadDetail,
    watchDetail,
    unwatchDetail,
    decide,
    pruneDecisions,
    nextDecisionEnd,
    list,
    refresh,
    select,
    invalidate,
    nextExpiry,
    expire,
    confirm,
    approve,
    execute,
    revoke,
    applyLifecycle,
    start,
    stop
  }
}

export type ArtifactActionsModel = ReturnType<typeof createArtifactActions>

export const useArtifactActionsStore = defineStore('artifact-actions', () => {
  const stores = new Map<string, ArtifactActionsModel>()
  // The store identity comes from the server answer, not from the catalog page.
  const model = shallowRef<ArtifactActionsModel | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  // A chat card asks the layout to open the full dialog on this request.
  const openRequest = shallowRef<{ id: string; nonce: number } | null>(null)
  let openNonce = 0
  function requestOpen(id: string) {
    openRequest.value = { id, nonce: ++openNonce }
  }
  function forStore(storeId: string) {
    let result = stores.get(storeId)
    if (!result) {
      result = createArtifactActions(storeId)
      stores.set(storeId, result)
    }
    return result
  }
  function release(keep: string | null) {
    for (const [id, value] of stores) {
      if (id === keep) continue
      value.stop()
      stores.delete(id)
    }
  }
  const bootstrap = singleFlight(async () => {
    loading.value = true
    error.value = null
    try {
      const result = await api.list()
      release(result.storeId)
      const next = forStore(result.storeId)
      model.value = next
      await next.start(result)
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      loading.value = false
    }
  })
  function dispose() {
    release(null)
    model.value = null
  }
  return {
    model,
    loading,
    error,
    openRequest,
    requestOpen,
    forStore,
    bootstrap,
    dispose
  }
})

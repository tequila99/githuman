import { applyUiMessages, uiError } from '../../adapters/a2ui/validate.ts'
import { MAX_UI_SURFACES } from '../../../shared/a2ui/constants.ts'
import type {
  UiRenderInput,
  UiSurfaceState,
  UiEvent,
  UiRenderResult
} from '../../../shared/a2ui/types.ts'
import { isRecord } from '../../../shared/utils/guards.ts'

export class UiSurfaces {
  #surfaces = new Map<string, UiSurfaceState>()
  #revision = 0
  #version = 0
  get(surfaceId: string) {
    return structuredClone(this.#surfaces.get(surfaceId))
  }
  state() {
    return structuredClone([...this.#surfaces.values()])
  }
  clear() {
    this.#surfaces.clear()
    this.#version++
  }
  hasAction(surfaceId: string, sourceComponentId: string, name: string) {
    const component = this.#surfaces
      .get(surfaceId)
      ?.snapshot.components.find(c => c.id === sourceComponentId)
    const action = component?.action
    return (
      isRecord(action) && isRecord(action.event) && action.event.name === name
    )
  }
  async render(
    input: UiRenderInput,
    accept: (event: UiEvent) => boolean = () => true,
    publish: (event: UiEvent) => void = () => {}
  ): Promise<UiRenderResult> {
    const version = this.#version
    const first = input.messages[0]
    const payload = isRecord(first) && Object.values(first).find(isRecord)
    const id =
      payload && typeof payload.surfaceId === 'string' ? payload.surfaceId : ''
    const current = this.#surfaces.get(id)
    const result = await applyUiMessages(current?.snapshot, input.messages)
    if ('errors' in result) return result
    if (version !== this.#version) {
      return uiError('ui_conflict', 'Surface changed during validation.')
    }
    if (!current && !result.deleted && this.#surfaces.size >= MAX_UI_SURFACES) {
      return uiError('ui_limit_exceeded', 'Too many surfaces.')
    }
    const revision = current ? current.revision + 1 : this.#revision + 1
    const title =
      input.title === null ? undefined : (input.title ?? current?.title)
    const event: UiEvent = {
      type: 'ui',
      surfaceId: result.surfaceId,
      revision,
      ...(title ? { title } : {}),
      ...(result.deleted
        ? { deleted: true }
        : {
            snapshot: result.snapshot,
            messages: structuredClone(input.messages)
          })
    }
    if (!accept(event)) {
      return uiError('ui_budget_exceeded', 'UI event budget exceeded.')
    }
    this.#revision = Math.max(this.#revision, revision)
    this.#version++
    if (result.deleted) {
      this.#surfaces.delete(id)
    } else {
      this.#surfaces.set(id, {
        surfaceId: id,
        revision,
        ...(title ? { title } : {}),
        snapshot: result.snapshot
      })
    }
    publish(event)
    return {
      applied: true,
      surfaceId: id,
      revision,
      components: result.snapshot?.components.length ?? 0,
      ...(result.deleted ? { deleted: true } : {})
    }
  }
}

import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core/processing'
import { NodeResolver } from '@a2ui/web_core/resolution'
import type { ComponentNode } from '@a2ui/web_core/resolution'
import { reactive, shallowRef } from 'vue'
import { createQuasarCatalog } from './catalog.ts'
import { safeHttpUrl } from './url-policy.ts'
import type { ProcessableMessagePayload, A2uiHostOptions } from './types.ts'

export function createA2uiSurfaceController(options: A2uiHostOptions = {}) {
  const actionsEnabled = shallowRef(options.actionsEnabled ?? true)
  const actionsDisabledHint = shallowRef(options.actionsDisabledHint ?? '')
  const revision = shallowRef(0)
  const touched = reactive(new Map<string, Set<string>>())
  let disposed = false
  let userActivation = false
  const resolvers = new Map<string, NodeResolver>()
  function error(code: string, message: string) {
    options.onError?.({ code, message })
  }
  function openUrl(value: unknown) {
    const url = safeHttpUrl(value)
    if (userActivation && url && !disposed) options.onOpenUrl?.(url)
  }
  function makeProcessor(): MessageProcessor {
    const instance = new MessageProcessor(
      [createQuasarCatalog({ openUrl, formatLocale: options.formatLocale })],
      async action => {
        if (!actionsEnabled.value || disposed) return
        const surface = instance.model.getSurface(action.surfaceId)
        await options.onAction?.({
          ...action,
          ...(surface?.sendDataModel
            ? { dataModel: structuredClone(surface.dataModel.get('/')) }
            : {})
        })
      },
      { version: '1.0', validationConfig: STRICT_VALIDATION }
    )
    instance.model.onError.subscribe(e => options.onError?.(e))
    instance.model.onSurfaceDeleted.subscribe(id => {
      touched.delete(id)
      resolvers.get(id)?.dispose()
      resolvers.delete(id)
    })
    return instance
  }
  let processor = makeProcessor()
  function clearResolvers() {
    for (const resolver of resolvers.values()) resolver.dispose()
    resolvers.clear()
    touched.clear()
  }
  function applyMessages(messages: ProcessableMessagePayload) {
    if (disposed) return
    const list = Array.isArray(messages) ? messages : [messages]
    for (const message of list) {
      if (
        message &&
        typeof message === 'object' &&
        'callRendererFunction' in message
      ) {
        error('UNSUPPORTED_FUNCTION', 'Renderer RPC is not supported.')
        continue
      }
      try {
        processor.processMessages(message)
      } catch (e) {
        if (!(e && typeof e === 'object' && 'code' in e)) {
          error('INVALID_MESSAGE', e instanceof Error ? e.message : String(e))
        }
      }
    }
    for (const [id, resolver] of resolvers) {
      if (!processor.model.getSurface(id)) {
        resolver.dispose()
        resolvers.delete(id)
      }
    }
    revision.value++
  }
  return {
    options,
    dense: options.size === 'sm' || Boolean(options.dense),
    actionsEnabled,
    actionsDisabledHint,
    revision,
    get processor() {
      return processor
    },
    touch(node: ComponentNode) {
      const surface = node.context?.dataContext.surface
      if (
        !surface ||
        processor.model.getSurface(surface.id) !== surface ||
        node.disposed
      ) {
        return
      }
      if (!touched.has(surface.id)) touched.set(surface.id, new Set())
      touched.get(surface.id)!.add(node.instanceId)
    },
    wasTouched(node: ComponentNode, anyField = false) {
      const surface = node.context?.dataContext.surface
      const fields = surface && touched.get(surface.id)
      return anyField
        ? Boolean(fields?.size)
        : Boolean(fields?.has(node.instanceId))
    },
    error,
    applyMessages,
    applySnapshot(snapshot: ProcessableMessagePayload) {
      if (disposed) return
      clearResolvers()
      processor.dispose()
      processor = makeProcessor()
      applyMessages(snapshot)
    },
    resolver(surfaceId: string) {
      if (disposed) return undefined
      const surface = processor.model.getSurface(surfaceId)
      if (!surface) return undefined
      let resolver = resolvers.get(surfaceId)
      if (!resolver) {
        resolver = new NodeResolver(surface)
        resolvers.set(surfaceId, resolver)
      }
      return resolver
    },
    setActionsEnabled(value: boolean, hint = '') {
      actionsEnabled.value = value
      actionsDisabledHint.value = hint
    },
    async activate(action: unknown) {
      if (disposed || typeof action !== 'function') return
      userActivation = true
      try {
        const result = action()
        userActivation = false
        await result
      } catch (e) {
        error('INVALID_ACTION', String(e))
      } finally {
        userActivation = false
      }
    },
    openLink(value: unknown) {
      const url = safeHttpUrl(value)
      if (url && !disposed) options.onOpenUrl?.(url)
    },
    dispose() {
      if (disposed) return
      disposed = true
      clearResolvers()
      processor.dispose()
      revision.value++
    }
  }
}
export type A2uiSurfaceController = ReturnType<
  typeof createA2uiSurfaceController
>

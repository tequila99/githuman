import { isRecord } from '../../../shared/utils/guards.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'
import * as limits from '../../../shared/a2ui/constants.ts'
import type { UiSurfaceSnapshot } from '../../../shared/a2ui/types.ts'

export function uiError(
  code: string,
  message: string,
  messageIndex = 0,
  path = '/'
) {
  return {
    applied: false as const,
    errors: [{ code, message, messageIndex, path }]
  }
}

export function checkDepth(value: unknown, depth = 0): boolean {
  if (depth > limits.MAX_UI_DEPTH) return false
  return (
    !value ||
    typeof value !== 'object' ||
    Object.values(value).every(child => checkDepth(child, depth + 1))
  )
}

function checkMedia(value: unknown): boolean {
  if (typeof value !== 'string') return true
  if (
    /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]*={0,2}$/i.test(value)
  ) {
    return Buffer.byteLength(value) <= 24 * 1024
  }
  if (
    value !== value.trim() ||
    value
      .split('')
      .some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127) ||
    !/^https?:\/\//i.test(value)
  ) {
    return false
  }
  try {
    const url = new URL(value)
    return !url.username && !url.password
  } catch {
    return false
  }
}

export async function applyUiMessages(
  current: UiSurfaceSnapshot | undefined,
  messages: unknown[]
) {
  if (
    !messages.length ||
    messages.length > limits.MAX_UI_MESSAGES_PER_CALL ||
    Buffer.byteLength(JSON.stringify(messages)) > limits.MAX_UI_DELTA_BYTES ||
    !checkDepth(messages)
  ) {
    return uiError(
      'ui_limit_exceeded',
      'Message size, count or depth exceeds the limit.'
    )
  }
  const { MessageProcessor, STRICT_VALIDATION } =
    await import('@a2ui/web_core/processing')
  const { basicCatalog } = await import('@a2ui/web_core/catalogs/basic/v1')
  const { buildComponentRefMap, V10_CHILD_REF_OPTIONS } =
    await import('@a2ui/web_core/validation')
  const refMap = buildComponentRefMap(basicCatalog, V10_CHILD_REF_OPTIONS)
  let messageIndex = 0
  const errors: {
    messageIndex: number
    code: string
    path: string
    message: string
  }[] = []
  const processor = new MessageProcessor([basicCatalog], undefined, {
    version: '1.0',
    validationConfig: STRICT_VALIDATION
  })
  processor.model.onError.subscribe(error => {
    if (errors.length < limits.MAX_UI_ERRORS) {
      errors.push({
        messageIndex,
        code: error.code,
        path:
          Array.isArray(error.details) &&
          isRecord(error.details[0]) &&
          typeof error.details[0].path === 'string'
            ? error.details[0].path
            : '/',
        message: error.message
      })
    }
  })
  try {
    const first = messages[0]
    if (!isRecord(first)) {
      return uiError('invalid_message', 'Expected a message object.')
    }
    const operation = Object.keys(first).find(key => key !== 'version')
    const payload = operation && first[operation]
    if (!isRecord(payload) || typeof payload.surfaceId !== 'string') {
      return uiError('invalid_message', 'Expected a surfaceId.')
    }
    const surfaceId = payload.surfaceId
    if (current) {
      processor.processMessages({
        version: '1.0',
        createSurface: {
          surfaceId,
          ...structuredClone(current),
          dataModel: isRecord(current.dataModel)
            ? structuredClone(current.dataModel)
            : {}
        }
      })
      processor.processMessages({
        version: '1.0',
        updateDataModel: {
          surfaceId,
          path: '/',
          value: structuredClone(current.dataModel)
        }
      })
    }
    if (!current && operation !== 'createSurface') {
      return uiError('surface_missing', 'Create the surface first.')
    }
    const scan = (value: unknown, component = false, path = '/') => {
      if (!value || typeof value !== 'object') return
      if (isRecord(value)) {
        if ('callAgentFunction' in value || 'callRendererFunction' in value) {
          throw Object.assign(new Error('RPC is not supported.'), {
            code: 'unsupported_rpc',
            path
          })
        }
        if (
          typeof value['@call'] === 'string' &&
          !basicCatalog.functions.has(value['@call'])
        ) {
          throw Object.assign(new Error('Unknown function.'), {
            code: 'unknown_function',
            path: path + '/@call'
          })
        }
        if (
          component &&
          value.component === 'Image' &&
          !checkMedia(value.url)
        ) {
          throw Object.assign(new Error('Unsafe image URL.'), {
            code: 'unsafe_media_url',
            path: path + '/url'
          })
        }
        if (
          component &&
          value.component === 'Icon' &&
          isRecord(value.name) &&
          'svgPath' in value.name
        ) {
          throw Object.assign(new Error('SVG paths are not supported.'), {
            code: 'unsupported_icon',
            path: path + '/name'
          })
        }
      }
      Object.entries(value).forEach(([key, child]) =>
        scan(
          child,
          false,
          `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`
        )
      )
    }
    for (const [index, message] of messages.entries()) {
      messageIndex = index
      if (!isRecord(message) || message.version !== '1.0') {
        return uiError(
          'invalid_version',
          'Expected version 1.0.',
          index,
          '/version'
        )
      }
      const keys = Object.keys(message).filter(key => key !== 'version')
      const key = keys[0]
      const body = key && message[key]
      if (
        keys.length !== 1 ||
        !key ||
        ![
          'createSurface',
          'updateComponents',
          'updateDataModel',
          'deleteSurface'
        ].includes(key) ||
        !isRecord(body) ||
        body.surfaceId !== surfaceId
      ) {
        return uiError(
          'invalid_message',
          'Expected one operation on the same surface.',
          index
        )
      }
      if (
        key === 'createSurface' &&
        (current ||
          index !== 0 ||
          body.catalogId !== limits.A2UI_BASIC_CATALOG_ID ||
          'theme' in body)
      ) {
        return uiError(
          'invalid_create',
          'Invalid createSurface or catalog.',
          index,
          '/createSurface'
        )
      }
      if (key === 'deleteSurface' && messages.length !== 1) {
        return uiError(
          'invalid_delete',
          'Delete must be a separate call.',
          index
        )
      }
      if (key === 'createSurface' || key === 'updateComponents') {
        if (Array.isArray(body.components)) {
          for (const [componentIndex, component] of body.components.entries()) {
            scan(component, true, `/${key}/components/${componentIndex}`)
          }
        }
      }
      processor.processMessages(message)
      if (errors.length) return { applied: false as const, errors }
    }
    const surface = processor.model.getSurface(surfaceId)
    if (!surface) return { surfaceId, deleted: true as const }
    const components: Record<string, unknown>[] = [
      ...surface.componentsModel.values
    ].map(component => ({
      id: component.id,
      component: component.type,
      ...structuredClone(component.properties),
      ...(component.metadata
        ? { '@metadata': structuredClone(component.metadata) }
        : {})
    }))
    const snapshot: UiSurfaceSnapshot = {
      catalogId: limits.A2UI_BASIC_CATALOG_ID,
      sendDataModel: surface.sendDataModel,
      components,
      dataModel: structuredClone(surface.dataModel.get('/'))
    }
    if (
      components.length > limits.MAX_UI_COMPONENTS ||
      Buffer.byteLength(JSON.stringify(snapshot)) >
        limits.MAX_UI_SURFACE_BYTES ||
      !checkDepth(snapshot.dataModel)
    ) {
      return uiError(
        'ui_limit_exceeded',
        'Surface exceeds its budget.',
        messageIndex
      )
    }
    const byId = new Map(components.map(c => [String(c.id), c]))
    let nodes = 0
    const visit = (
      id: string,
      depth: number,
      ancestors: Set<string>,
      context = '/'
    ) => {
      if (
        ++nodes > limits.MAX_UI_COMPONENTS ||
        depth > limits.MAX_UI_DEPTH ||
        ancestors.has(id)
      ) {
        throw new Error(
          'Component tree exceeds its budget or contains a cycle.'
        )
      }
      const c = byId.get(id)
      if (!c) throw new Error(`Missing component ${id}.`)
      const next = new Set(ancestors).add(id)
      const definition = refMap[String(c.component)]
      const refs = (value: unknown, nested?: ReadonlySet<string>) => {
        if (typeof value === 'string') {
          visit(value, depth + 1, next, context)
        } else if (Array.isArray(value)) {
          for (const child of value) refs(child, nested)
        } else if (isRecord(value)) {
          if (
            typeof value.componentId === 'string' &&
            typeof value.path === 'string'
          ) {
            const path = value.path.startsWith('/')
              ? value.path
              : `${context === '/' ? '' : context}/${value.path}`
            const items = surface.dataModel.get(path)
            if (Array.isArray(items)) {
              for (let i = 0; i < items.length; i++) {
                visit(value.componentId, depth + 1, next, `${path}/${i}`)
              }
            }
          } else if (nested) {
            for (const key of nested) refs(value[key])
          }
        }
      }
      if (definition) {
        for (const key of definition.singleRefs) refs(c[key])
        for (const key of definition.listRefs) {
          refs(c[key], definition.nestedRefs?.[key])
        }
      }
    }
    visit('root', 1, new Set())
    return { surfaceId, snapshot }
  } catch (error) {
    if (isRecord(error) && typeof error.path === 'string' && errors[0]) {
      errors[0].path = error.path
    }
    return errors.length
      ? { applied: false as const, errors }
      : uiError(
          isRecord(error) && typeof error.code === 'string'
            ? error.code
            : 'invalid_surface',
          errorMessage(error),
          messageIndex,
          isRecord(error) && typeof error.path === 'string' ? error.path : '/'
        )
  } finally {
    processor.dispose()
  }
}

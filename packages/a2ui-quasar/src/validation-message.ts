import type { ComponentNode } from '@a2ui/web_core/resolution'
import type { NodeRendererProps } from './node-renderer.ts'
import { labels } from './i18n.ts'

export function validationMessages(
  node: ComponentNode,
  errorCount: number,
  fallback: string
): string[] {
  const context = node.context
  const rules = context?.componentModel.properties['@checks']
  if (!context || !Array.isArray(rules) || !errorCount) return []
  // The binder discards successful rules and their indices. Resolve mixed checks in the same data scope.
  const failed =
    rules.length === errorCount
      ? rules
      : rules.filter(rule => {
          const result = context.dataContext.resolveDynamicValue<unknown>(
            rule.condition
          )
          if (result && typeof result === 'object' && 'valid' in result) {
            const severity = 'severity' in result ? result.severity : 'error'
            return (
              result.valid !== true &&
              severity !== 'warning' &&
              severity !== 'info'
            )
          }
          return !result
        })
  return failed.map(rule => rule.message ?? fallback)
}

export function visibleValidationMessages(
  props: NodeRendererProps,
  anyField = false
) {
  if (!props.controller.wasTouched(props.node, anyField)) return []
  const errors = props.bindings.value('validationErrors')
  return validationMessages(
    props.node,
    errors?.length ?? 0,
    labels(props.controller.options.locale).invalid
  )
}

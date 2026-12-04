import {
  Type,
  type SchemaOptions,
  type TLiteral,
  type TSchema,
  type TUnion
} from '@sinclair/typebox'

/**
 * A nullable value for a response schema. Request schemas put `Type.Null()`
 * first instead, because Fastify's Ajv coerces null into the first type.
 */
export function Nullable<T extends TSchema>(schema: T) {
  const { description } = schema
  return Type.Union(
    [schema, Type.Null()],
    typeof description === 'string' ? { description } : {}
  )
}

type LiteralTuple<T extends readonly string[]> = {
  -readonly [K in keyof T]: TLiteral<T[K]>
}

/**
 * A union of the literals in `values`. The array is the only source of the
 * allowed values, so a runtime list and its schema cannot drift apart.
 */
export function LiteralUnion<T extends readonly [string, ...string[]]>(
  values: T,
  options: SchemaOptions = {}
): TUnion<LiteralTuple<T>> {
  const literals =
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Mapping preserves tuple length and order; Fastify requires this tuple type.
    values.map(value => Type.Literal(value)) as LiteralTuple<T>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Type.Union widens a generic tuple; the mapped type above fixes its length and order.
  return Type.Union(literals, options) as TUnion<LiteralTuple<T>>
}

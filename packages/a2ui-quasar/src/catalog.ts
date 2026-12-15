import { Catalog, createFunctionImplementation } from '@a2ui/web_core/catalog'
import {
  TextApi,
  ImageApi,
  IconApi,
  VideoApi,
  AudioPlayerApi,
  RowApi,
  ColumnApi,
  ListApi,
  CardApi,
  TabsApi,
  ModalApi,
  DividerApi,
  ButtonApi,
  TextFieldApi,
  CheckBoxApi,
  ChoicePickerApi,
  SliderApi,
  DateTimeInputApi,
  createBasicCatalogFunctions
} from '@a2ui/web_core/catalogs/basic/v1'
import { safeHttpUrl } from './url-policy.ts'

// Keep the published catalog identity for protocol compatibility.
export const CATALOG_ID =
  'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'
// Preserve the upstream document for exact schema comparison.
const DOCUMENT_OPTIONS = {
  schemaUri: 'https://json-schema.org/draft/2020-12/schema',
  schemaId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
  title: 'A2UI Basic Catalog',
  description: 'Unified catalog of basic A2UI components and functions.',
  instructions:
    'For layout, use the Row and Column components to organize other components.\n\n## Catalog Guidelines\n\n1. String Concatenation & Formatting: A2UI does not support binary operators like \'+\' or formatting symbols. To concatenate strings or dynamically inject data bindings into text, you must use the catalog function `formatString(value)` where the value string contains placeholders formatted as `${expression}`:\n   formatString("Hello ${/user/name}")\n\n2. Strict Hierarchy: You must strictly adhere to the requested component nesting and hierarchy. If the prompt specifies that a component is \'inside\' or \'contained in\' another component, you MUST place it as a child of that specific component, not as a sibling or in a different container.\n\n3. Validation Checks: When components support validation checks, specify any custom error messages directly as the \'message\' inside the check. Do NOT create separate text-display components to display validation errors.\n\n## Examples\n\nExample 1: Dynamic text form\n```json\n[\n  {\n    "version": "1.0",\n    "createSurface": {\n      "surfaceId": "main",\n      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",\n      "components": [\n        {\n          "id": "root",\n          "component": "Column",\n          "children": ["repField", "valueField"]\n        },\n        {\n          "id": "repField",\n          "component": "TextField",\n          "label": "Representative",\n          "value": {"@path": "/form/rep"},\n          "placeholder": "Enter name"\n        },\n        {\n          "id": "valueField",\n          "component": "TextField",\n          "label": "Deal Value",\n          "value": {"@path": "/form/value"},\n          "placeholder": "0.00",\n          "variant": "number",\n          "@checks": [\n            {\n              "condition": {\n                "@call": "required",\n                "args": {"value": {"@path": "/form/value"}}\n              },\n              "message": "Deal value is required."\n            }\n          ]\n        }\n      ],\n      "dataModel": {\n        "form": {\n          "rep": "John Doe",\n          "value": 1500.00\n        }\n      }\n    }\n  }\n]\n```\n\nExample 2: Dynamic list with templates\n```json\n[\n  {\n    "version": "1.0",\n    "createSurface": {\n      "surfaceId": "main",\n      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",\n      "components": [\n        {\n          "id": "root",\n          "component": "Card",\n          "child": "breedList"\n        },\n        {\n          "id": "breedList",\n          "component": "List",\n          "children": {\n            "path": "/breeds",\n            "componentId": "breedTemplate"\n          },\n          "direction": "horizontal"\n        },\n        {\n          "id": "breedTemplate",\n          "component": "Image",\n          "url": {"@path": "url"}\n        }\n      ],\n      "dataModel": {\n        "breeds": [\n          {\n            "url": "https://example.com/poodle.jpg"\n          },\n          {\n            "url": "https://example.com/lab.jpg"\n          }\n        ]\n      }\n    }\n  }\n]\n```',
  declaredProtocolVersion: '1.0',
  commonTypesUri: 'common_types.json'
}
export function createQuasarCatalog(
  options: {
    openUrl?: (url: string) => void
    formatLocale?: string | undefined
  } = {}
) {
  const functions = createBasicCatalogFunctions({
    locale: options.formatLocale ?? 'en-US'
  }).map(fn =>
    fn.name === 'openUrl'
      ? createFunctionImplementation(fn, args => {
          const url = safeHttpUrl(args.url)
          if (url) options.openUrl?.(url)
          return undefined
        })
      : fn
  )
  return new Catalog(
    CATALOG_ID,
    '1.0',
    [
      TextApi,
      ImageApi,
      IconApi,
      VideoApi,
      AudioPlayerApi,
      RowApi,
      ColumnApi,
      ListApi,
      CardApi,
      TabsApi,
      ModalApi,
      DividerApi,
      ButtonApi,
      TextFieldApi,
      CheckBoxApi,
      ChoicePickerApi,
      SliderApi,
      DateTimeInputApi
    ],
    functions,
    DOCUMENT_OPTIONS
  )
}

// Keep wire messages compatible with the renderer.
export const A2UI_PROTOCOL_VERSION = '1.0'
// Use the same catalog identity on server and client.
export const A2UI_BASIC_CATALOG_ID =
  'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'
// Bound work per atomic render call.
export const MAX_UI_MESSAGES_PER_CALL = 20
// Bound retained memory per surface.
export const MAX_UI_SURFACE_BYTES = 32 * 1024
// Reject oversized input before loading the processor.
export const MAX_UI_DELTA_BYTES = 32 * 1024
// Bound component definitions and expanded template instances.
export const MAX_UI_COMPONENTS = 200
// Bound recursive input and component traversal.
export const MAX_UI_DEPTH = 16
// Bound active surfaces per chat.
export const MAX_UI_SURFACES = 10
// Bound retained UI events independently of event count.
export const MAX_UI_BUFFER_BYTES = 4 * 1024 * 1024
// Bound untrusted form context per user turn.
export const MAX_UI_ACTION_BYTES = 16 * 1024
// Bound validation feedback sent to the agent.
export const MAX_UI_ERRORS = 20

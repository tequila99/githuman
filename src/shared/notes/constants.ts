// Bound note text in UTF-8 bytes for reads, writes and request schemas.
export const MAX_NOTE_BYTES = 5_000_000
// JSON escapes a control character as `\u00XX`: six bytes for one byte of text.
const NOTE_JSON_ESCAPE_FACTOR = 6
// Room for the other body fields: path, version and IDs.
const NOTE_BODY_FIELDS_BYTES = 1024 * 1024
// Bound the HTTP body of note text routes; a note under the limit does not get 413.
export const MAX_NOTE_BODY_BYTES =
  NOTE_JSON_ESCAPE_FACTOR * MAX_NOTE_BYTES + NOTE_BODY_FIELDS_BYTES
// Bound image uploads in both the browser and the multipart parser.
export const MAX_NOTE_ASSET_BYTES = 10_000_000

// Bound the entries of one group move or delete, so one request keeps a short file phase.
export const NOTES_BATCH_LIMIT = 200

// PDF imports require confirmation above the smaller threshold.
export const NOTE_PDF_WARNING_BYTES = 50_000_000
export const MAX_NOTE_PDF_BYTES = 100_000_000
// This bounds useful downloads in one client operation.
export const MAX_NOTE_IMPORT_BYTES = 200_000_000

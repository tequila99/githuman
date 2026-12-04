export type PreviewSource =
  | { type: 'file'; path: string; ref: string }
  | { type: 'local'; id: string }
  | { type: 'artifact'; storeId: string; artifactId: string }
  | { type: 'message'; sessionId: string; messageId: string }
  | { type: 'wiki-snapshot'; wikiId: string; file: string }
  | { type: 'wiki-answer'; operationId: string }
export interface PreviewTab {
  id: string
  kind: 'markdown' | 'diagram' | 'image' | 'pdf' | 'text'
  source: PreviewSource
  title: string
  index: number
  fingerprint: string
  scroll: { x: number; y: number }
  line?: number | undefined
  column?: number | undefined
  scale: number
}
export interface PreviewData {
  text: string
  image: string
  pdf: File | null
  loading: boolean
  error: string | null
  missing:
    | 'file'
    | 'message'
    | 'attachment'
    | 'diagram'
    | 'binary'
    | 'answer'
    | null
  loaded: boolean
  stale: boolean
  /** Verified targets of a saved wiki answer. */
  wikiCitations?: { wikiId: string; slug: string }[]
}

export interface PreviewOpenOptions {
  line?: number | undefined
  column?: number | undefined
  title: string
  /** A heading fragment for this navigation; it is not a saved view preference. */
  anchor?: string
  /** Position of the diagram or attachment inside its source. */
  index?: number
  /** Content that identifies a diagram or an image inside its source. */
  content?: string
  /** Full source text; lets an edited diagram keep its tab. */
  sourceText?: string
}

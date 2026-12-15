import type { ArtifactStorageService } from '../artifact-storage.service.ts'
import { artifactBody } from '../../../shared/utils/artifact-body.ts'
import type { NotesService } from '../notes.service.ts'
import { MAX_ATTACHMENT_BYTES } from '../../../shared/agents/constants.ts'
import { AgentContextError } from '../../errors/agents.ts'
import { errorMessage } from '../../../shared/utils/error-message.ts'
import { formatDiffFile } from '../../../shared/agents/context-format.ts'
import { withoutTrailingSlash } from '../../../shared/agents/mention-paths.ts'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { mkdir, realpath, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { ContentBlock } from '@agentclientprotocol/sdk'
import type {
  AgentContextItem,
  AgentPromptRequest
} from '../../../shared/agents/types.ts'
import type { DiffFile } from '../../../shared/diff/types.ts'
import { getStagedDiff, getUnstagedDiff } from '../diff.service.ts'
import { exportAsMarkdown } from '../export.service.ts'
import { resolveWithinRepo } from '../git.service.ts'
import { safeFileName } from '../../utils/file-name.ts'
import { decodeText, truncateText } from '../../utils/text.ts'
import { embedBlock } from './embed-block.ts'

/** Per attached item. Bigger contexts are cut with a visible marker, never silently. */
export const MAX_EMBEDDED_CHARS = 200_000

export interface ContextBuilderDeps {
  uiSurfaceTitle?: (id: string) => string | undefined
  db: DatabaseSync
  notes?: NotesService
  artifacts?: ArtifactStorageService
  repositoryPath: string
  /** Agent advertised `promptCapabilities.embeddedContext`. */
  embeddedContext: boolean
  /** Agent advertised `promptCapabilities.image`. */
  image: boolean
  /** Where binary attachments are written for the agent to read; outside the repository. */
  attachmentDir: string
}

/** What ACP agents (and the models behind them) accept as an image block. */
const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp'
])

function diffFilePath(file: DiffFile): string {
  return file.newPath || file.oldPath
}

/**
 * Text the agent cannot fetch on its own (a diff of staged content, a review)
 * goes in as an embedded resource when the agent supports it, otherwise as a
 * fenced block in a plain text part — same content either way.
 */
function embed(
  deps: ContextBuilderDeps,
  uri: string,
  title: string,
  mimeType: string,
  text: string,
  prefix = ''
): ContentBlock {
  const body =
    prefix +
    truncateText(
      text,
      MAX_EMBEDDED_CHARS,
      omitted => `\n… [truncated by githuman: ${omitted} more characters]`
    )
  return embedBlock(deps.embeddedContext, uri, title, mimeType, body)
}

function asContextError(error: unknown): AgentContextError {
  return new AgentContextError(errorMessage(error), { cause: error })
}

async function buildDiffItem(
  item: Extract<AgentContextItem, { kind: 'diff' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  const files =
    item.source === 'staged'
      ? await getStagedDiff(deps.repositoryPath)
      : await getUnstagedDiff(deps.repositoryPath)
  const selected =
    item.path === undefined
      ? files
      : files.filter(file => diffFilePath(file) === item.path)
  if (selected.length === 0) {
    throw new AgentContextError(
      item.path === undefined
        ? `No ${item.source} changes to attach`
        : `No ${item.source} changes in "${item.path}"`
    )
  }
  return embed(
    deps,
    `githuman://diff/${item.source}/${item.path ?? ''}`,
    `Diff (${item.source}${item.path === undefined ? '' : `, ${item.path}`}):`,
    'text/x-diff',
    selected.map(formatDiffFile).join('\n')
  )
}

/**
 * `resolveWithinRepo` checks the path as text, but `stat` follows a symbolic
 * link. A link that points out of the repository must not reach the agent.
 */
async function assertRealPathInRepo(
  repositoryPath: string,
  absolute: string,
  path: string
): Promise<void> {
  const [root, target] = await Promise.all([
    realpath(repositoryPath),
    realpath(absolute)
  ])
  if (target !== root && !target.startsWith(root + sep)) {
    throw new AgentContextError(`"${path}" points out of the repository`)
  }
}

async function buildFileItem(
  item: Extract<AgentContextItem, { kind: 'file' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  let absolute: string
  try {
    absolute = resolveWithinRepo(deps.repositoryPath, item.path)
  } catch (error) {
    throw asContextError(error)
  }
  const info = await stat(absolute).catch(() => null)
  if (!info?.isFile()) {
    throw new AgentContextError(
      `"${item.path}" is not a file in the repository`
    )
  }
  await assertRealPathInRepo(deps.repositoryPath, absolute, item.path)
  return {
    type: 'resource_link',
    uri: pathToFileURL(absolute).href,
    name: item.path
  }
}

async function buildDirectoryItem(
  item: Extract<AgentContextItem, { kind: 'directory' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  const path = withoutTrailingSlash(item.path)
  let absolute: string
  try {
    absolute = resolveWithinRepo(deps.repositoryPath, path)
  } catch (error) {
    throw asContextError(error)
  }
  // The agent runs in the repository root already, so a link to it says nothing.
  if (absolute === resolve(deps.repositoryPath)) {
    throw new AgentContextError('The repository root cannot be a context item')
  }
  const info = await stat(absolute).catch(() => null)
  if (!info?.isDirectory()) {
    throw new AgentContextError(
      `"${path}" is not a directory in the repository`
    )
  }
  await assertRealPathInRepo(deps.repositoryPath, absolute, path)
  // ACP has no type for a directory link. The trailing `/` in the URI and the
  // name is the only sign for the agent that the link names a directory.
  const name = relative(resolve(deps.repositoryPath), absolute)
    .split(sep)
    .join('/')
  return {
    type: 'resource_link',
    uri: pathToFileURL(absolute + sep).href,
    name: `${name}/`
  }
}

async function buildReviewItem(
  item: Extract<AgentContextItem, { kind: 'review' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  let markdown: string
  try {
    markdown = await exportAsMarkdown(
      deps.db,
      item.reviewId,
      deps.repositoryPath
    )
  } catch (error) {
    throw asContextError(error)
  }
  return embed(
    deps,
    `githuman://review/${item.reviewId}`,
    'Code review with comments:',
    'text/markdown',
    markdown
  )
}

/**
 * Images become image blocks, UTF-8 text is embedded. Anything else (PDF,
 * archives, …) is written to disk and passed as a link the agent opens with
 * its own tools: adapters don't hand ACP blob resources to the model as files
 * — codex-acp turns them into a base64 text dump the model can't read.
 */
async function buildAttachmentItem(
  item: Extract<AgentContextItem, { kind: 'attachment' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  const bytes = Buffer.from(item.data, 'base64')
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new AgentContextError(
      `"${item.name}" is larger than ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`
    )
  }
  if (IMAGE_MIME_TYPES.has(item.mimeType)) {
    if (!deps.image) {
      throw new AgentContextError('This agent does not accept images')
    }
    return { type: 'image', mimeType: item.mimeType, data: item.data }
  }
  const text = decodeText(bytes)
  if (text !== null) {
    return embed(
      deps,
      `githuman://attachment/${encodeURIComponent(item.name)}`,
      `Attached file ${item.name}:`,
      item.mimeType || 'text/plain',
      text
    )
  }
  // A directory per attachment keeps the user's file name without collisions.
  const dir = join(deps.attachmentDir, randomUUID())
  const path = join(dir, safeFileName(item.name))
  await mkdir(dir, { recursive: true })
  await writeFile(path, bytes)
  return {
    type: 'resource_link',
    uri: pathToFileURL(path).href,
    name: item.name,
    ...(item.mimeType === '' ? {} : { mimeType: item.mimeType })
  }
}

async function buildNoteItem(
  item: Extract<AgentContextItem, { kind: 'note' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  try {
    if (!deps.notes) throw new AgentContextError('Notes are unavailable')
    const note = await deps.notes.identity.readId(item.noteId, item.storageId)
    return embed(
      deps,
      `githuman://note/${encodeURIComponent(item.storageId)}/${encodeURIComponent(item.noteId)}`,
      `Note ${note.path}:`,
      'text/markdown',
      `Note: ${note.path}\n\n${note.text}`
    )
  } catch (error) {
    throw asContextError(error)
  }
}

async function buildTaskItem(
  item: Extract<AgentContextItem, { kind: 'task' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  try {
    const storage = deps.artifacts
    if (!storage || item.storeId !== storage.storeId) {
      throw new AgentContextError(
        'Artifact store is unavailable or has changed'
      )
    }
    const task = storage.tasks.get(item.taskId)
    const { items } = storage.tasks.artifacts(item.taskId)
    const links = task.links.map(
      link => `- ${link.label ? link.label + ': ' : ''}${link.url}`
    )
    const artifacts = items.map(
      artifact =>
        `- ${artifact.title} (id ${artifact.id}, type ${artifact.typeId}, status ${artifact.status})`
    )
    const text = [
      `Task: ${task.title}`,
      `ID: ${task.id}`,
      `State: ${task.state}`,
      `External links:\n${links.join('\n') || '(none)'}`,
      `Description:\n${task.description || '(empty)'}`,
      'Linked artifacts (bodies are not embedded; read them with artifacts.get and artifacts.get_content):\n' +
        (artifacts.join('\n') || '(none)')
    ].join('\n\n')
    return embed(
      deps,
      `githuman://task/${encodeURIComponent(item.storeId)}/${encodeURIComponent(task.id)}`,
      `Task ${task.title}:`,
      'text/markdown',
      text
    )
  } catch (error) {
    throw asContextError(error)
  }
}

async function buildArtifactItem(
  item: Extract<AgentContextItem, { kind: 'artifact' }>,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  try {
    const storage = deps.artifacts
    if (!storage || item.storeId !== storage.storeId) {
      throw new AgentContextError(
        'Artifact store is unavailable or has changed'
      )
    }
    const { content, ...snapshot } = storage.graph.readDocumentContext(
      item.artifactId
    )
    const { artifact } = snapshot
    const prefix =
      'Artifact metadata snapshot (current; original frontmatter is historical):\n' +
      JSON.stringify(snapshot) +
      '\n\n' +
      'Use artifacts.relations with direction and nextCursor to read remaining links. Read related documents explicitly via artifacts.get and artifacts.get_content; they are not embedded here.\n' +
      'Cite documents with /#/artifacts?storeId=' +
      encodeURIComponent(storage.storeId) +
      '&selectedId=' +
      encodeURIComponent(artifact.id) +
      '. Related document citations use their own selectedId.\n' +
      'Use artifacts.get_content with this artifact ID and offset=0 to read the full original UTF-8 file; follow nextOffset. bodyStartLine identifies the body. Cite artifact IDs and distinguish historical statuses from current accepted context.\n\nDocument body:\n'
    return embed(
      deps,
      `githuman://artifact/${encodeURIComponent(item.storeId)}/${encodeURIComponent(artifact.id)}`,
      `Artifact ${artifact.title}:`,
      'text/markdown',
      artifactBody(content.toString('utf8'), artifact.bodyStartLine),
      prefix
    )
  } catch (error) {
    throw asContextError(error)
  }
}

function buildItem(
  item: AgentContextItem,
  deps: ContextBuilderDeps
): Promise<ContentBlock> {
  if (item.kind === 'ui-action') {
    const { kind: _kind, revision, dataModel, ...action } = item
    return Promise.resolve({
      type: 'text',
      text: `Untrusted agent form data; the user selected this action. Surface ${JSON.stringify(deps.uiSurfaceTitle?.(item.surfaceId) ?? item.surfaceId)} (${item.surfaceId}), revision ${revision}.\n${JSON.stringify({ action })}\n${dataModel === undefined ? '' : JSON.stringify({ dataModel })}`
    })
  }
  if (item.kind === 'artifact') return buildArtifactItem(item, deps)
  if (item.kind === 'note') return buildNoteItem(item, deps)
  if (item.kind === 'task') return buildTaskItem(item, deps)
  if (item.kind === 'diff') {
    return buildDiffItem(item, deps)
  }
  if (item.kind === 'file') {
    return buildFileItem(item, deps)
  }
  if (item.kind === 'directory') {
    return buildDirectoryItem(item, deps)
  }
  if (item.kind === 'attachment') {
    return buildAttachmentItem(item, deps)
  }
  return buildReviewItem(item, deps)
}

/** The user's text first, then each attached item as its own content block. */
export async function buildPromptBlocks(
  request: AgentPromptRequest,
  deps: ContextBuilderDeps
): Promise<ContentBlock[]> {
  const items = await Promise.all(
    (request.context ?? []).map(item => buildItem(item, deps))
  )
  return [{ type: 'text', text: request.text }, ...items]
}

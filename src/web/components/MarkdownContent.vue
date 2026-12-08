<script setup lang="ts">
import { parseArtifactLink } from '@/utils/windows/artifact-link'
import { computed, useTemplateRef, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { useCodeBlockCopy } from '@/composables/use-code-block-copy'
import { useMermaidBlocks } from '@/composables/use-mermaid-blocks'
import { renderMarkdown, type WikiLinkTarget } from '@/utils/markdown'
import { usePreviewStore } from '@/stores/windows/preview-store'
import { useAgentStore } from '@/stores/agent-store'
import { errorMessage } from '@/utils/error-message'
import { useProjectFilesStore } from '@/stores/project-files-store'
import {
  parseProjectFileLink,
  projectFileFromQuery,
  projectFileRoute
} from '@/utils/windows/project-file-link'
import { useRepositoryStore } from '@/stores/repository-store'
import {
  PROJECT_FILE_INVALID_QUERY,
  PROJECT_FILE_ROUTE
} from '@/constants/project-files'
import { WORKTREE_REF } from '@/constants/git'
import type { PreviewSource } from '@/types/windows/preview'

// Start of every link that this component opens in the preview window.
const OPEN_ROUTE_PREFIX = PROJECT_FILE_ROUTE + '?'

const props = withDefaults(
  defineProps<{
    text: string
    disableImages?: boolean
    headingAnchors?: boolean
    mermaidDebounce?: number
    previewSource?: PreviewSource
    previewTitle?: string
    fileLinks?: boolean
    /** `document` gives the note typography (ADR 0087); chat keeps `compact`. */
    variant?: 'compact' | 'document'
    /** Resolves [[slug]] links of a wiki page; other text keeps the brackets. */
    wikiLink?: (target: string, heading: string | null) => WikiLinkTarget
  }>(),
  {
    mermaidDebounce: 0,
    variant: 'compact'
  }
)
const emit = defineEmits<{
  /** A plain click on a wikilink; the page navigates inside its wiki. */
  wikiLink: [target: string, heading: string | null]
}>()
const { t } = useI18n()
const router = useRouter()
const $q = useQuasar()
const body = useTemplateRef<HTMLElement>('body')
const preview = usePreviewStore()
const agents = useAgentStore()
const repository = useRepositoryStore()
const projectFiles = useProjectFilesStore()
const html = computed(() =>
  renderMarkdown(props.text, {
    disableImages: props.disableImages,
    copyLabel: t('agent.code.copy'),
    headingAnchors: props.headingAnchors,
    fileLink: props.fileLinks ? rewriteFileLink : undefined,
    wikiLink: props.wikiLink
  })
)
const { copyCodeBlock } = useCodeBlockCopy(html)
useMermaidBlocks(
  body,
  html,
  () => $q.dark.isActive,
  () => t('agent.diagram.failed'),
  () => props.mermaidDebounce
)

watchEffect(() => {
  if (props.fileLinks && !projectFiles.ready) {
    void projectFiles.prepare().catch(() => {})
  }
})
function rewriteFileLink(href: string): string {
  if (!repository.info || !projectFiles.ready) return href
  if (parseArtifactLink(href, window.location.href)) return href
  const source = props.previewSource
  try {
    const link = parseProjectFileLink(href, {
      repositoryPath: repository.info.path,
      origin: window.location.origin,
      origins: projectFiles.origins,
      from: source?.type === 'file' ? source.path : ''
    })
    return link
      ? router.resolve(
          projectFileRoute(
            link,
            source?.type === 'file' ? source.ref : WORKTREE_REF
          )
        ).href
      : href
  } catch {
    return router.resolve(PROJECT_FILE_ROUTE + '?' + PROJECT_FILE_INVALID_QUERY)
      .href
  }
}
function openArtifactLink(event: MouseEvent): boolean {
  const anchor =
    event.target instanceof Element ? event.target.closest('a') : null
  if (!anchor || !body.value?.contains(anchor)) return false
  const link = parseArtifactLink(
    anchor.getAttribute('href') ?? '',
    window.location.href
  )
  if (!link) return false
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return true
  }
  event.preventDefault()
  preview.open(
    'markdown',
    { type: 'artifact', ...link },
    {
      title: anchor.textContent?.trim() || t('windows.preview')
    }
  )
  return true
}
async function openFileLink(event: MouseEvent): Promise<boolean> {
  if (!props.fileLinks) return false
  const anchor =
    event.target instanceof Element ? event.target.closest('a') : null
  if (!anchor || !body.value?.contains(anchor)) return false
  const href = anchor.getAttribute('href') ?? ''
  const url = new URL(href, window.location.href)
  const target = url.hash.startsWith('#' + OPEN_ROUTE_PREFIX)
    ? url.hash.slice(1)
    : url.pathname + url.search
  if (
    url.origin !== window.location.origin ||
    !target.startsWith(OPEN_ROUTE_PREFIX)
  ) {
    return false
  }
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return true
  }
  event.preventDefault()
  try {
    const query = new URL(target, window.location.origin).searchParams
    const request = projectFileFromQuery(key => query.get(key))
    if (!request) throw new Error(t('windows.fileLinkFailed'))
    await projectFiles.open(request.link, request.ref)
  } catch (failure) {
    $q.notify({ type: 'negative', message: errorMessage(failure) })
  }
  return true
}
function openDiagram(event: Event) {
  const box =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('.agent-mermaid')
      : null
  const source = props.previewSource
  if (!box || !body.value?.contains(box) || !source) return
  const index = Number(box.dataset.diagramIndex ?? 0)
  const title =
    props.previewTitle ??
    (source.type === 'message'
      ? (agents.chats[source.sessionId]?.info.name ?? t('agent.diagram.title'))
      : source.type === 'file'
        ? source.path
        : t('windows.preview'))
  preview.open('diagram', source, {
    title: `${title} · ${t('windows.diagram')} · ${index + 1}`,
    index,
    content: box.dataset.source ?? '',
    sourceText: props.text
  })
}

function openWikiLink(event: MouseEvent): boolean {
  const anchor =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('a[data-wiki-target]')
      : null
  if (!props.wikiLink || !anchor || !body.value?.contains(anchor)) return false
  // A modified click keeps the browser behavior, for example a new tab.
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return true
  }
  event.preventDefault()
  emit(
    'wikiLink',
    anchor.dataset.wikiTarget ?? '',
    anchor.dataset.wikiHeading ?? null
  )
  return true
}
async function onClick(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    openWikiLink(event) ||
    openArtifactLink(event) ||
    (await openFileLink(event))
  ) {
    return
  }
  const button =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-copy]')
      : null
  if (!button) {
    openDiagram(event)
    return
  }
  const copied = await copyCodeBlock(button, {
    copy: t('agent.code.copy'),
    copied: t('agent.code.copied')
  })
  if (!copied) {
    $q.notify({ type: 'negative', message: t('agent.code.copyFailed') })
  }
}
</script>

<template>
  <div>
    <!-- Trusted: renderMarkdown escapes raw HTML and rejects unsafe URLs. -->
    <div
      ref="body"
      class="md-content"
      :class="{ 'md-document': variant === 'document' }"
      @click="onClick"
      @keydown.enter="openDiagram"
      v-html="html"
    />
  </div>
</template>

import type { Wiki } from '@/api/types'
import type { WikiPageGroup } from '@/composables/wiki/use-wiki-sidebar'

export interface WikiTreeNode {
  id: string
  label: string
  kind: 'wiki' | 'group' | 'page'
  /** Wiki ID for a wiki node, page slug for a page node. */
  key: string
  valid: boolean
  children?: WikiTreeNode[]
}

export const wikiNodeId = (wikiId: string) => `wiki:${wikiId}`
export const groupNodeId = (wikiId: string, key: string) =>
  `group:${wikiId}:${key}`
export const pageNodeId = (slug: string) => `page:${slug}`

/** Tree node that a route selects: a page, else the wiki folder. */
export function selectedWikiNode(
  wikiId: string | null,
  slug: string | null
): string | null {
  if (slug) return pageNodeId(slug)
  return wikiId ? wikiNodeId(wikiId) : null
}

/**
 * Wikis are folders. Only the open wiki has children, because the store
 * holds the pages of one wiki: its page groups are folders and pages are files.
 */
export function buildWikiTree(
  wikis: readonly Wiki[],
  wikiId: string | null,
  groups: readonly WikiPageGroup[]
): WikiTreeNode[] {
  return wikis.map(wiki => ({
    id: wikiNodeId(wiki.id),
    label: wiki.name,
    kind: 'wiki',
    key: wiki.id,
    valid: true,
    children:
      wiki.id === wikiId && groups.length
        ? groups.map(group => ({
            id: groupNodeId(wiki.id, group.key),
            label: group.label,
            kind: 'group',
            key: group.key,
            valid: true,
            children: group.pages.map(page => ({
              id: pageNodeId(page.slug),
              label: page.title,
              kind: 'page',
              key: page.slug,
              valid: page.valid
            }))
          }))
        : []
  }))
}

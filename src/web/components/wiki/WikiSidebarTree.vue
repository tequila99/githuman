<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { QTree } from 'quasar'
import {
  mdiAlertCircleOutline,
  mdiFileOutline,
  mdiFolderOpenOutline,
  mdiFolderOutline
} from '@mdi/js'
import type { Wiki } from '@/api/types'
import type { WikiPageGroup } from '@/composables/wiki/use-wiki-sidebar'
import { useAppTheme } from '@/composables/use-app-theme'
import {
  buildWikiTree,
  groupNodeId,
  selectedWikiNode,
  wikiNodeId,
  type WikiTreeNode
} from '@/utils/wiki-tree'

const props = defineProps<{
  wikis: readonly Wiki[]
  wikiId: string | null
  groups: WikiPageGroup[]
  error: string | null
  pageCount: number
  slug: string | null
}>()
const emit = defineEmits<{ wiki: [id: string]; page: [slug: string] }>()
const { t } = useI18n()
const { isDark } = useAppTheme()
const tree = useTemplateRef<QTree>('tree')
const nodes = computed(() =>
  buildWikiTree(props.wikis, props.wikiId, props.groups)
)
const selected = computed(() => selectedWikiNode(props.wikiId, props.slug))
const expanded = ref<string[]>([])
// Group folders that the user already saw: a refresh must not reopen a closed one.
const seen = new Set<string>()

// The open wiki and its new groups show open.
watch(
  () => [props.wikiId, props.groups.map(group => group.key)] as const,
  ([wikiId, keys], previous) => {
    const open = new Set(expanded.value)
    if (wikiId && wikiId !== previous?.[0]) open.add(wikiNodeId(wikiId))
    for (const key of keys) {
      const id = groupNodeId(wikiId ?? '', key)
      if (!seen.has(id)) open.add(id)
      seen.add(id)
    }
    expanded.value = [...open]
  },
  { immediate: true }
)

function select(id: string | null) {
  const node = id ? tree.value?.getNodeByKey(id) : null
  if (!node) return
  const item = node as WikiTreeNode
  if (item.kind === 'wiki') {
    emit('wiki', item.key)
  } else if (item.kind === 'page') {
    emit('page', item.key)
  } else {
    // A group folder only opens and closes.
    tree.value?.setExpanded(item.id, !expanded.value.includes(item.id))
  }
}
</script>
<template>
  <div class="column no-wrap fit">
    <q-tree
      ref="tree"
      class="wiki-tree col scroll q-px-md q-py-xs"
      :dark="isDark"
      :text-color="isDark ? 'grey-3' : 'dark'"
      :nodes="nodes"
      node-key="id"
      :selected="selected"
      no-selection-unset
      v-model:expanded="expanded"
      @update:selected="select"
    >
      <template #default-header="{ node, expanded: open }">
        <div class="row items-center no-wrap q-gutter-x-xs wiki-tree__header">
          <q-icon
            :name="
              node.kind === 'page'
                ? mdiFileOutline
                : open
                  ? mdiFolderOpenOutline
                  : mdiFolderOutline
            "
            class="app-icon-neutral"
            size="xs"
          />
          <span class="wiki-tree__label ellipsis" :title="node.label">{{
            node.label
          }}</span>
          <q-icon
            v-if="!node.valid"
            color="negative"
            size="xs"
            :name="mdiAlertCircleOutline"
          />
        </div>
      </template>
    </q-tree>
    <p v-if="error" class="text-negative q-px-md">{{ error }}</p>
    <p v-else-if="wikiId && !pageCount" class="text-grey q-px-md">{{
      t('wiki.noPages')
    }}</p>
  </div>
</template>
<style scoped>
.wiki-tree {
  font-family: var(--font-agent);
  min-height: 0;
}
.wiki-tree__header {
  min-width: 0;
  flex: 1;
}
.wiki-tree__label {
  min-width: 0;
}
</style>

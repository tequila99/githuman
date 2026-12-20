<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import WikiGraphBar from '@/components/wiki/WikiGraphBar.vue'
import GraphCanvas from '@/components/graph/GraphCanvas.vue'
import { useWikiGraphStore } from '@/stores/wiki-graph-store'
import { usePaneVisibility } from '@/composables/use-pane-visibility'
import { buildWikiGraph } from '@/utils/wiki-graph'
import type { GraphLayout, GraphLink, GraphNode } from '@/types/graph'
import type { WikiGraph } from '@/api/types'

// Legend entries; the colour tokens come from app.scss.
const KIND_TOKENS = {
  entity: '--app-graph-entity',
  concept: '--app-graph-concept',
  index: '--app-graph-index'
} as const satisfies Record<WikiGraph['nodes'][number]['kind'], string>

const props = defineProps<{ wikiId: string }>()
const emit = defineEmits<{ select: [slug: string] }>()
const { t } = useI18n()
const store = useWikiGraphStore()
const paneVisible = usePaneVisibility()
const canvas = useTemplateRef<InstanceType<typeof GraphCanvas>>('canvas')

// The wiki of this instance: the key of the parent keeps it fixed while mounted.
const wikiId = props.wikiId
const state = computed(() => store.stateOf(wikiId))
// Each store patch gives a new state object. These computed values keep the
// model, so the stale and error flags do not restart the simulation.
const graph = computed(() => state.value.graph)
const showIndexValue = computed(() => state.value.showIndex)
const showIsolatedValue = computed(() => state.value.showIsolated)
const model = computed(() =>
  graph.value
    ? buildWikiGraph(graph.value, {
        showIndex: showIndexValue.value,
        showIsolated: showIsolatedValue.value
      })
    : null
)
const nodes = computed<GraphNode[]>(
  () =>
    model.value?.nodes.map(node => ({
      id: node.slug,
      caption: node.title,
      radius: node.radius,
      colorToken: KIND_TOKENS[node.kind]
    })) ?? []
)
const links = computed<GraphLink[]>(
  () => model.value?.links.map(([source, target]) => ({ source, target })) ?? []
)
const legend = computed(() => {
  const kinds: (keyof typeof KIND_TOKENS)[] = ['entity', 'concept']
  if (state.value.showIndex) kinds.push('index')
  return kinds.map(kind => ({ kind, token: KIND_TOKENS[kind] }))
})
const showIndex = computed({
  get: () => state.value.showIndex,
  set: value => store.setFilters(wikiId, { showIndex: value })
})
const showIsolated = computed({
  get: () => state.value.showIsolated,
  set: value => store.setFilters(wikiId, { showIsolated: value })
})
const showCanvas = computed(
  () => paneVisible() && model.value !== null && nodes.value.length > 0
)
// Camera scale reported by the canvas.
const zoom = ref(1)
const totalNodes = computed(() => state.value.graph?.nodes.length ?? 0)

onMounted(() => void store.attach(wikiId))
onBeforeUnmount(() => store.detach(wikiId))
function saveLayout(layout: GraphLayout) {
  store.saveLayout(wikiId, layout)
}
</script>

<template>
  <div class="wiki-graph column no-wrap fit" data-testid="wiki-graph">
    <WikiGraphBar
      v-model:show-index="showIndex"
      v-model:show-isolated="showIsolated"
      :legend="legend"
      :zoom="showCanvas ? zoom : null"
      @fit="canvas?.fit()"
      @zoom-in="canvas?.zoomIn()"
      @zoom-out="canvas?.zoomOut()"
      @zoom-reset="canvas?.zoomReset()"
    />
    <div
      v-if="state.graph && state.error"
      class="text-negative q-px-md text-caption"
    >
      {{ t('wiki.graph.refreshError', { message: state.error }) }}
      <q-btn
        flat
        dense
        no-caps
        :label="t('wiki.graph.retry')"
        @click="store.load()"
      />
    </div>
    <div class="col relative-position">
      <div
        v-if="!state.graph && state.error"
        class="text-negative q-pa-lg column items-start q-gutter-sm"
      >
        <span>{{ t('wiki.graph.error', { message: state.error }) }}</span>
        <q-btn
          flat
          no-caps
          :label="t('wiki.graph.retry')"
          @click="store.load()"
        />
      </div>
      <div v-else-if="!state.graph" class="q-pa-lg text-grey">
        <q-spinner size="sm" class="q-mr-sm" />{{ t('wiki.graph.loading') }}
      </div>
      <div v-else-if="!totalNodes" class="q-pa-lg text-grey">
        {{ t('wiki.graph.empty') }}
      </div>
      <div v-else-if="!nodes.length" class="q-pa-lg text-grey">
        {{ t('wiki.graph.filtered') }}
      </div>
      <GraphCanvas
        v-if="showCanvas && model"
        ref="canvas"
        :key="wikiId"
        data-graph-canvas
        :nodes="nodes"
        :links="links"
        :neighbors="model.neighbors"
        :layout="state.layout"
        @select="slug => emit('select', slug)"
        @layout="saveLayout"
        @zoom="scale => (zoom = scale)"
      />
    </div>
  </div>
</template>

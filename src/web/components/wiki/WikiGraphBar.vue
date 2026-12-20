<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  mdiFitToScreenOutline,
  mdiMagnifyMinusOutline,
  mdiMagnifyPlusOutline,
  mdiMagnifyScan
} from '@mdi/js'
import {
  GRAPH_ZOOM_MAX,
  GRAPH_ZOOM_MIN,
  GRAPH_ZOOM_RESET
} from '@/constants/graph'

// Half of one percent: the displayed value is rounded to whole percents.
const ZOOM_EPSILON = 0.005

const props = defineProps<{
  legend: { kind: string; token: string }[]
  // Camera scale; null while the graph is not shown.
  zoom: number | null
}>()
const showIndex = defineModel<boolean>('showIndex', { required: true })
const showIsolated = defineModel<boolean>('showIsolated', { required: true })
defineEmits<{ fit: []; zoomIn: []; zoomOut: []; zoomReset: [] }>()
const { t } = useI18n()
const percent = computed(() =>
  props.zoom === null ? '—' : `${Math.round(props.zoom * 100)}%`
)
const canZoomIn = computed(
  () => props.zoom !== null && props.zoom < GRAPH_ZOOM_MAX - ZOOM_EPSILON
)
const canZoomOut = computed(
  () => props.zoom !== null && props.zoom > GRAPH_ZOOM_MIN + ZOOM_EPSILON
)
const canReset = computed(
  () =>
    props.zoom !== null &&
    Math.abs(props.zoom - GRAPH_ZOOM_RESET) > ZOOM_EPSILON
)
</script>

<template>
  <div class="wiki-graph-bar row items-center q-gutter-sm q-px-md q-py-xs">
    <q-toggle v-model="showIndex" dense :label="t('wiki.graph.index')" />
    <q-toggle v-model="showIsolated" dense :label="t('wiki.graph.isolated')" />
    <q-space />
    <span
      v-for="item in legend"
      :key="item.kind"
      class="row items-center text-caption"
    >
      <span
        class="wiki-graph-dot q-mr-xs"
        :style="{ background: `var(${item.token})` }"
      />
      {{ t(`wiki.graph.legend.${item.kind}`) }}
    </span>
    <span class="row items-center no-wrap">
      <q-btn
        flat
        dense
        round
        :icon="mdiMagnifyMinusOutline"
        :disable="!canZoomOut"
        :aria-label="t('wiki.graph.zoomOut')"
        @click="$emit('zoomOut')"
      >
        <q-tooltip>{{ t('wiki.graph.zoomOut') }}</q-tooltip>
      </q-btn>
      <span
        class="wiki-graph-zoom text-caption text-center"
        role="status"
        aria-live="polite"
        :aria-label="t('wiki.graph.zoom')"
        >{{ percent }}</span
      >
      <q-btn
        flat
        dense
        round
        :icon="mdiMagnifyPlusOutline"
        :disable="!canZoomIn"
        :aria-label="t('wiki.graph.zoomIn')"
        @click="$emit('zoomIn')"
      >
        <q-tooltip>{{ t('wiki.graph.zoomIn') }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        dense
        round
        :icon="mdiMagnifyScan"
        :disable="!canReset"
        :aria-label="t('wiki.graph.zoomReset')"
        @click="$emit('zoomReset')"
      >
        <q-tooltip>{{ t('wiki.graph.zoomReset') }}</q-tooltip>
      </q-btn>
    </span>
    <q-btn
      flat
      dense
      round
      :icon="mdiFitToScreenOutline"
      :aria-label="t('wiki.graph.fit')"
      @click="$emit('fit')"
    >
      <q-tooltip>{{ t('wiki.graph.fit') }}</q-tooltip>
    </q-btn>
  </div>
</template>

<style scoped>
.wiki-graph-zoom {
  min-width: 3.5em;
}
.wiki-graph-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
</style>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { mdiFitToScreenOutline } from '@mdi/js'

defineProps<{ legend: { kind: string; token: string }[] }>()
const showIndex = defineModel<boolean>('showIndex', { required: true })
const showIsolated = defineModel<boolean>('showIsolated', { required: true })
defineEmits<{ fit: [] }>()
const { t } = useI18n()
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
.wiki-graph-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
</style>

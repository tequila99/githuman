<script setup lang="ts">
import { watch } from 'vue'
import type { NodeRendererProps } from '../node-renderer.ts'
import { QIcon, QSeparator } from 'quasar'
import { iconPath, ICONS } from '../icons.ts'
import { labels } from '../i18n.ts'
import SurfaceImage from './SurfaceImage.vue'
import SurfaceAudio from './SurfaceAudio.vue'
import SurfaceModal from './SurfaceModal.vue'
import SurfaceNode from './SurfaceNode.vue'
import SurfaceVideo from './SurfaceVideo.vue'
const props = defineProps<NodeRendererProps>()
const { value, child } = props.bindings

const textLabels = labels(props.controller.options.locale)
watch(
  () => value('name'),
  name => {
    if (
      props.node.type === 'Icon' &&
      (typeof name !== 'string' || !Object.hasOwn(ICONS, name))
    ) {
      props.controller.error(
        'UNSUPPORTED_ICON',
        'Only catalog icon names are supported.'
      )
    }
  },
  { immediate: true }
)
</script>
<template>
  <SurfaceImage
    :compact="controller.options.size === 'sm'"
    :flat="controller.options.flat ?? false"
    :dense="controller.dense"
    v-if="node.type === 'Image'"
    :url="value('url')"
    :description="value('description')"
    :fit="value('fit')"
    :variant="value('variant')"
    :allow-external="controller.options.imagePolicy === 'allow'"
    :show-label="textLabels.show"
  />
  <QIcon
    v-else-if="node.type === 'Icon'"
    size="var(--a2ui-icon-size)"
    :name="iconPath(value('name'))"
  />
  <QSeparator
    v-else-if="node.type === 'Divider'"
    :vertical="value('axis') === 'vertical'"
  />
  <SurfaceAudio
    :compact="controller.options.size === 'sm'"
    :flat="controller.options.flat ?? false"
    :dense="controller.dense"
    v-else-if="node.type === 'AudioPlayer'"
    :url="value('url')"
    :description="value('description')"
    :allow-external="controller.options.imagePolicy === 'allow'"
    :labels="textLabels"
  />
  <SurfaceVideo
    :compact="controller.options.size === 'sm'"
    :flat="controller.options.flat ?? false"
    :dense="controller.dense"
    v-else-if="node.type === 'Video'"
    :url="value('url')"
    :poster-url="value('posterUrl')"
    :allow-external="controller.options.imagePolicy === 'allow'"
    :load-label="textLabels.load"
  />
  <SurfaceModal
    :compact="controller.options.size === 'sm'"
    :flat="controller.options.flat ?? false"
    :dense="controller.dense"
    v-else-if="node.type === 'Modal'"
    :close-label="textLabels.close"
  >
    <template #trigger
      ><SurfaceNode
        v-if="child('trigger')"
        :node="child('trigger')!"
        :controller="controller"
        :allowed="allowed"
    /></template>
    <SurfaceNode
      v-if="child('content')"
      :node="child('content')!"
      :controller="controller"
      :allowed="allowed"
    />
  </SurfaceModal>
  <span v-else>{{ textLabels.unsupported }}</span>
</template>

<script setup lang="ts">
import { mdiPlus } from '@mdi/js'
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import ReviewCreateDialog from '@/components/ReviewCreateDialog.vue'
import { useActiveReviewStore } from '@/stores/active-review-store'
import { useAppInfoStore } from '@/stores/app-info-store'
import { useDiffStore } from '@/stores/diff-store'
import type { Review } from '@/api/types'
import type { TouchPanValue } from 'quasar'

type TouchPanDetails = Parameters<NonNullable<TouchPanValue>>[0]

const emit = defineEmits<{ (e: 'created', review: Review): void }>()
const activeReviewStore = useActiveReviewStore()
const diffStore = useDiffStore()
const appInfo = useAppInfoStore()
const { activeReview } = storeToRefs(activeReviewStore)
const { changedPaths } = storeToRefs(diffStore)
const createDialogOpen = ref(false)
const openFab = ref(false)

const fabPos = ref<[number, number]>([18, 18])
const draggingFab = ref(false)

// Only reads diff/active-review state — the hosting page keeps it fresh
// (FileExplorer.vue on Changes, ReviewsPage.vue). Fetching here too
// duplicated those requests on every change (#28).
//
// Disabled with nothing to review (no staged or unstaged changes — a
// 'local' review snapshots both, see ADR 0018) or while a review is already
// in progress on this branch (only one active review at a time).
const disabled = computed(
  () => changedPaths.value.length === 0 || activeReview.value !== null
)

function moveFab(ev: TouchPanDetails) {
  draggingFab.value = ev.isFirst !== true && ev.isFinal !== true

  fabPos.value = [
    fabPos.value[0] - (ev.delta?.x ?? 0),
    fabPos.value[1] - (ev.delta?.y ?? 0)
  ]
}

function onCreated(review: Review) {
  activeReviewStore.setActiveReview(review)
  emit('created', review)
}
</script>

<template>
  <q-page-sticky
    v-if="appInfo.repositoryAvailable"
    position="bottom-right"
    :offset="fabPos"
  >
    <q-fab
      v-model="openFab"
      :icon="mdiPlus"
      color="accent"
      :disable="disabled || draggingFab"
      v-touch-pan.prevent.mouse="moveFab"
      @click="createDialogOpen = true"
    />
  </q-page-sticky>
  <ReviewCreateDialog
    v-model="createDialogOpen"
    @created="onCreated"
    @hide="openFab = false"
  />
</template>

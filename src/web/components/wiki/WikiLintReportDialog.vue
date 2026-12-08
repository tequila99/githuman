<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogHeader from '@/components/DialogHeader.vue'
import DialogButton from '@/components/buttons/DialogButton.vue'
import WikiFindingList from './WikiFindingList.vue'
import { useWikiLintReport } from '@/composables/wiki/use-wiki-lint-report'

const props = defineProps<{ wikiId: string | null }>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ page: [slug: string] }>()
const { t } = useI18n()
const state = useWikiLintReport()
const tab = ref<'post' | 'pre'>('post')
// A structure check has no "before": its findings are what the check found.
const hasPre = computed(() => state.report.value?.kind === 'semantic')
const shownTotal = computed(() =>
  tab.value === 'pre'
    ? (state.report.value?.preTotal ?? 0)
    : (state.report.value?.postTotal ?? 0)
)

watch(open, shown => {
  if (!shown || !props.wikiId) return
  tab.value = 'post'
  void state.load(props.wikiId)
})
function openPage(slug: string) {
  emit('page', slug)
  open.value = false
}
</script>
<template>
  <q-dialog v-model="open">
    <q-card class="wiki-lint-report">
      <DialogHeader
        :title="t('wiki.lint.reportTitle')"
        :close-label="t('common.close')"
      />
      <q-card-section class="column no-wrap q-gutter-y-sm q-pt-none">
        <q-linear-progress v-if="state.loading.value" indeterminate />
        <div v-if="state.error.value" role="alert" class="text-negative">{{
          state.error.value
        }}</div>
        <div v-else-if="state.empty.value">{{ t('wiki.lint.none') }}</div>
        <template v-else-if="state.report.value">
          <q-banner
            v-if="state.report.value.stale"
            dense
            rounded
            class="bg-warning text-dark"
            data-testid="lint-stale"
          >
            {{ t('wiki.lint.stale') }}
          </q-banner>
          <div class="text-caption">
            {{ t(`wiki.lint.kind.${state.report.value.kind}`) }} ·
            {{ new Date(state.report.value.createdAt).toLocaleString() }} ·
            {{
              state.report.value.committed
                ? t('wiki.lint.changed')
                : t('wiki.lint.unchanged')
            }}
          </div>
          <div
            v-if="state.report.value.kind === 'semantic'"
            :class="
              state.report.value.semanticStatus === 'complete'
                ? 'text-positive'
                : 'text-warning'
            "
            data-testid="lint-semantic-status"
          >
            {{ t(`wiki.lint.semantic.${state.report.value.semanticStatus}`) }}
          </div>
          <div
            v-if="state.report.value.semanticText"
            class="wiki-lint-report__text"
          >
            {{ state.report.value.semanticText }}
          </div>
          <div v-if="state.report.value.edits.length">
            <div class="text-subtitle2">{{ t('wiki.lint.editsTitle') }}</div>
            <q-list dense separator>
              <q-item
                v-for="(edit, index) in state.report.value.edits"
                :key="index"
                :clickable="Boolean(edit.slug)"
                @click="edit.slug && openPage(edit.slug)"
              >
                <q-item-section>
                  <q-item-label>
                    {{ t(`wiki.lint.edits.${edit.kind}`) }}
                    <span v-if="edit.slug" class="text-weight-medium">
                      · {{ edit.slug }}</span
                    >
                  </q-item-label>
                  <q-item-label caption>{{ edit.detail }}</q-item-label>
                </q-item-section>
              </q-item>
            </q-list>
          </div>
          <q-tabs
            v-if="hasPre"
            v-model="tab"
            dense
            align="left"
            class="text-grey-7"
          >
            <q-tab name="post" :label="t('wiki.lint.remaining')" />
            <q-tab name="pre" :label="t('wiki.lint.before')" />
          </q-tabs>
          <div v-else class="text-subtitle2">{{
            t('wiki.lint.remaining')
          }}</div>
          <div v-if="!shownTotal">{{ t('wiki.checkClean') }}</div>
          <template v-else>
            <div class="text-caption">
              {{
                t('wiki.lint.shown', {
                  shown: state.findings.value[tab].length,
                  total: shownTotal
                })
              }}
            </div>
            <WikiFindingList
              :findings="state.findings.value[tab]"
              @page="openPage"
            />
            <DialogButton
              v-if="state.next.value[tab] !== null"
              :label="t('wiki.lint.more')"
              @click="props.wikiId && state.more(props.wikiId, tab)"
            />
          </template>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>
<style scoped>
.wiki-lint-report {
  width: 680px;
  max-width: 94vw;
}
.wiki-lint-report__text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>

<script setup lang="ts">
import { mdiBookOpenPageVariantOutline, mdiBookOutline } from '@mdi/js'
import WikiOperationPicker from './WikiOperationPicker.vue'
import WikiOperationRow from './WikiOperationRow.vue'
import OperationStatusDot from '@/components/OperationStatusDot.vue'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { Wiki, WikiOperation } from '@/api/types'
import { needsDecision } from '../../../shared/wiki/operation-state'
import AddButton from '@/components/buttons/AddButton.vue'
import DeleteButton from '@/components/buttons/DeleteButton.vue'
import EditButton from '@/components/buttons/EditButton.vue'
import { pageRoute } from '@/composables/wiki/use-wiki-routing'
import { useWikiStore } from '@/stores/wiki-store'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const store = useWikiStore()
const expanded = ref(false)
const operations = useWikiOperationsStore()
// An expanded menu shows each active librarian under the wikis of its operation.
const operationsByWiki = computed(() => {
  const result = new Map<string, WikiOperation[]>()
  for (const operation of operations.activeOperations) {
    for (const wikiId of operation.wikiIds) {
      result.set(wikiId, [...(result.get(wikiId) ?? []), operation])
    }
  }
  return result
})
// One title icon covers every librarian. One operation opens at once, several ask which.
const waiting = computed(() => operations.activeOperations.some(needsDecision))
const picking = ref(false)

function openOperations() {
  const [only, ...rest] = operations.activeOperations
  if (!only) return
  if (rest.length) {
    picking.value = true
  } else {
    void operations.openOperation(only.id)
  }
}

function openWiki(wiki: Wiki) {
  void router.push(pageRoute(wiki.id))
}
</script>

<template>
  <q-expansion-item
    v-model="expanded"
    expand-separator
    class="app-icon-expansion"
    expand-icon-class="app-icon-neutral"
  >
    <template #header>
      <q-item-section avatar>
        <q-icon
          class="app-icon-neutral"
          :name="mdiBookOpenPageVariantOutline"
        />
      </q-item-section>
      <q-item-section>
        <q-item-label class="wiki-menu__title">
          <span>{{ t('wiki.title') }}</span>
          <q-btn
            v-if="operations.activeOperations.length"
            flat
            round
            dense
            size="xs"
            :aria-label="t('wiki.operations')"
            @click.stop="openOperations"
          >
            <OperationStatusDot
              :state="waiting ? 'attention' : 'working'"
              :label="
                waiting ? t('wiki.ingest.needsDecision') : t('wiki.operations')
              "
            />
            <q-tooltip>{{ t('wiki.operations') }}</q-tooltip>
          </q-btn>
        </q-item-label>
      </q-item-section>
      <q-item-section side>
        <AddButton
          size="sm"
          :tooltip="t('wiki.new')"
          @click.stop="store.createOpen = true"
        />
      </q-item-section>
    </template>
    <q-list dense class="main-menu__sublist">
      <!-- The operation rows stay outside the item, so they do not change its height. -->
      <div v-for="wiki in store.wikis" :key="wiki.id" role="listitem">
        <q-item
          v-ripple
          dense
          clickable
          :active="
            route.name === 'wiki-page' && route.params.wikiId === wiki.id
          "
          active-class="text-primary"
          @click="openWiki(wiki)"
        >
          <q-item-section avatar class="main-menu__sublist-lead">
            <q-icon
              class="app-icon-neutral"
              size="16px"
              :name="mdiBookOutline"
            />
          </q-item-section>
          <q-item-section class="main-menu__sublist-text">
            <q-item-label lines="1" :title="wiki.name">{{
              wiki.name
            }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <div class="row no-wrap items-center">
              <EditButton
                size="sm"
                :tooltip="t('wiki.edit')"
                :aria-label="t('wiki.editNamed', { name: wiki.name })"
                @click.stop="store.openEdit(wiki)"
              />
              <DeleteButton
                size="sm"
                :tooltip="t('wiki.delete')"
                :aria-label="t('wiki.deleteNamed', { name: wiki.name })"
                @click.stop="store.openDelete(wiki)"
              />
            </div>
          </q-item-section>
        </q-item>
        <ul
          v-if="operationsByWiki.has(wiki.id)"
          class="wiki-menu__operations"
          :aria-label="t('wiki.librariansOf', { name: wiki.name })"
        >
          <li
            v-for="operation in operationsByWiki.get(wiki.id)"
            :key="operation.id"
          >
            <WikiOperationRow :operation="operation" />
          </li>
        </ul>
      </div>
      <q-item v-if="store.listError">
        <q-item-section role="alert" class="text-negative text-caption">
          {{ store.listError }}
        </q-item-section>
      </q-item>
      <q-item v-else-if="store.loaded && !store.wikis.length">
        <q-item-section class="text-caption text-grey-6">
          {{ t('wiki.none') }}
        </q-item-section>
      </q-item>
    </q-list>
  </q-expansion-item>
  <WikiOperationPicker v-model="picking" />
</template>

<style scoped>
.wiki-menu__title {
  display: flex;
  align-items: center;
  gap: 6px;
}
/* The left padding is the item padding and the icon column of the list. */
.wiki-menu__operations {
  margin: 0;
  padding: 0 16px 4px 56px;
  list-style: none;
}
</style>

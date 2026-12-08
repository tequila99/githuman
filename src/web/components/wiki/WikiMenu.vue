<script setup lang="ts">
import { mdiBookOpenPageVariantOutline } from '@mdi/js'
import WikiOperationRow from './WikiOperationRow.vue'
import { useWikiOperationsStore } from '@/stores/wiki-operations-store'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { Wiki, WikiOperation } from '@/api/types'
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
// The title shows the operations that have no listed wiki yet, for example routing.
// A collapsed menu hides the wikis, so the title then shows every operation.
const titleOperations = computed(() => {
  if (!expanded.value) return operations.activeOperations
  const listed = new Set(store.wikis.map(wiki => wiki.id))
  return operations.activeOperations.filter(
    operation => !operation.wikiIds.some(wikiId => listed.has(wikiId))
  )
})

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
        <q-item-label>{{ t('wiki.title') }}</q-item-label>
        <WikiOperationRow
          v-for="operation in titleOperations"
          :key="operation.id"
          :operation="operation"
        />
      </q-item-section>
      <q-item-section side>
        <AddButton
          size="sm"
          :tooltip="t('wiki.new')"
          @click.stop="store.createOpen = true"
        />
      </q-item-section>
    </template>
    <q-list dense class="wiki-menu__list">
      <q-item
        v-for="wiki in store.wikis"
        :key="wiki.id"
        v-ripple
        clickable
        :active="route.name === 'wiki-page' && route.params.wikiId === wiki.id"
        active-class="text-primary"
        @click="openWiki(wiki)"
      >
        <q-item-section class="wiki-menu__text">
          <q-item-label lines="1" :title="wiki.name">{{
            wiki.name
          }}</q-item-label>
          <WikiOperationRow
            v-for="operation in operationsByWiki.get(wiki.id)"
            :key="operation.id"
            :operation="operation"
          />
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
</template>

<style scoped>
/* The geometry repeats the template list, so the names align. */
.wiki-menu__list {
  padding: 4px 0 8px;
  /* Syne has no Cyrillic glyphs: one font keeps Latin and Cyrillic names alike. */
  font-family: var(--font-agent);
}
.wiki-menu__text {
  min-width: 0;
}
</style>

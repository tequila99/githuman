<script setup lang="ts">
import { mdiFileCogOutline, mdiFileStarOutline } from '@mdi/js'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_AGENT_TEMPLATES, type AgentTemplate } from '@/api/types'
import AddButton from '@/components/buttons/AddButton.vue'
import DeleteButton from '@/components/buttons/DeleteButton.vue'
import EditButton from '@/components/buttons/EditButton.vue'
import RefreshButton from '@/components/buttons/RefreshButton.vue'
import { ROLE_LABELS } from '@/constants/agent-template-roles'
import { useAgentTemplateDelete } from '@/composables/use-agent-template-delete'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import AgentTemplateDialog from './AgentTemplateDialog.vue'

const { t } = useI18n()
const store = useAgentTemplateStore()
const { busy, confirmDelete } = useAgentTemplateDelete()
const expanded = ref(false)
const formOpen = ref(false)
// The form copies its fields when it opens, so the target is set before it.
const formTemplate = shallowRef<AgentTemplate | null>(null)
const atLimit = computed(() => store.templates.length >= MAX_AGENT_TEMPLATES)

function openForm(template: AgentTemplate | null) {
  formTemplate.value = template
  formOpen.value = true
}

onMounted(() => void store.load())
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
        <q-icon class="app-icon-neutral" :name="mdiFileCogOutline" />
      </q-item-section>
      <q-item-section>{{ t('agent.templates.menuTitle') }}</q-item-section>
      <q-item-section side>
        <AddButton
          size="sm"
          :disable="atLimit"
          :tooltip="
            atLimit
              ? t('agent.templates.limitReached', { max: MAX_AGENT_TEMPLATES })
              : t('agent.templates.create')
          "
          @click.stop="openForm(null)"
        />
      </q-item-section>
    </template>
    <q-list dense class="agent-templates__list">
      <q-item v-for="template in store.templates" :key="template.id">
        <q-item-section avatar class="agent-templates__icon">
          <q-icon
            :class="template.roles.length ? 'text-primary' : 'app-icon-neutral'"
            :size="template.roles.length ? '18px' : '14px'"
            :title="
              template.roles.map(role => t(ROLE_LABELS[role])).join(', ') ||
              undefined
            "
            :aria-label="
              template.roles.map(role => t(ROLE_LABELS[role])).join(', ') ||
              undefined
            "
            :aria-hidden="template.roles.length ? 'false' : 'true'"
            :role="template.roles.length ? 'img' : undefined"
            :name="
              template.roles.length ? mdiFileStarOutline : mdiFileCogOutline
            "
          />
        </q-item-section>
        <q-item-section class="agent-templates__text">
          <q-item-label
            lines="1"
            :title="template.name"
            :class="{ 'text-weight-bold': template.roles.length > 0 }"
            >{{ template.name }}</q-item-label
          >
        </q-item-section>
        <q-item-section side>
          <div class="row no-wrap items-center">
            <EditButton
              size="sm"
              :disable="busy"
              :tooltip="t('agent.templates.edit')"
              :aria-label="
                t('agent.templates.editNamed', { name: template.name })
              "
              @click.stop="openForm(template)"
            />
            <DeleteButton
              size="sm"
              :disable="busy"
              :tooltip="t('agent.templates.delete')"
              :aria-label="
                t('agent.templates.deleteNamed', { name: template.name })
              "
              @click.stop="confirmDelete(template)"
            />
          </div>
        </q-item-section>
      </q-item>
      <q-item v-if="store.error">
        <q-item-section role="alert" class="text-negative text-caption">
          {{ store.error }}
        </q-item-section>
        <q-item-section side>
          <RefreshButton
            :tooltip="t('agent.templates.refresh')"
            @click="store.load()"
          />
        </q-item-section>
      </q-item>
      <q-item v-else-if="store.loaded && store.templates.length === 0">
        <q-item-section class="text-caption text-grey-6">
          {{ t('agent.templates.none') }}
        </q-item-section>
      </q-item>
    </q-list>
  </q-expansion-item>
  <AgentTemplateDialog
    v-if="formOpen"
    v-model="formOpen"
    :template="formTemplate"
  />
</template>

<style scoped>
/* The geometry repeats the chat list in MainMenu, so the names align. */
.agent-templates__list {
  padding: 4px 0 8px;
}
.agent-templates__icon {
  min-width: 28px;
  padding-left: 8px;
}
.agent-templates__text {
  font-family: var(--font-agent);
  min-width: 0;
}
</style>

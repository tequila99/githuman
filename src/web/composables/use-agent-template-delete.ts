import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import type { AgentTemplate } from '@/api/types'
import { useAgentTemplateStore } from '@/stores/agent-template-store'
import { useNotifyError } from './use-notify-error'

/** Confirms deletion and, for the default validator, its optional replacement. */
export function useAgentTemplateDelete() {
  const store = useAgentTemplateStore()
  const { t } = useI18n()
  const q = useQuasar()
  const notifyError = useNotifyError()
  const busy = ref(false)

  function confirmDelete(template: AgentTemplate) {
    if (busy.value) return
    busy.value = true
    const cancel = {
      label: t('agent.newChat.cancel'),
      flat: true,
      noCaps: true
    }
    const ok = {
      label: t('agent.templates.delete'),
      color: 'negative',
      flat: true,
      noCaps: true
    }

    async function remove(replacement?: AgentTemplate) {
      try {
        await store.remove(template.id, template.revision, replacement)
      } catch (cause) {
        notifyError(t('agent.templates.deleteFailed'), cause)
        await store.load()
      } finally {
        busy.value = false
      }
    }

    function confirmDefault() {
      const candidates = store.templates.filter(item => item.id !== template.id)
      const options = [
        { label: t('agent.templates.noReplacement'), value: '' },
        ...candidates.map(item => ({ label: item.name, value: item.id }))
      ]
      q.dialog({
        title: t('agent.templates.deleteDefaultTitle'),
        message: t('agent.templates.deleteDefaultMessage'),
        options: { type: 'radio', model: '', items: options },
        ok,
        cancel
      })
        .onOk((id: string) => {
          void remove(candidates.find(item => item.id === id))
        })
        .onCancel(() => {
          busy.value = false
        })
    }

    q.dialog({
      title: t('agent.templates.deleteTitle'),
      message: t('agent.templates.deleteMessage', { name: template.name }),
      ok,
      cancel
    })
      .onOk(() => {
        if (template.isDefaultValidator) {
          confirmDefault()
        } else {
          void remove()
        }
      })
      .onCancel(() => {
        busy.value = false
      })
  }

  return { busy, confirmDelete }
}

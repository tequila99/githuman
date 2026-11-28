import { computed, ref } from 'vue'
import { defineStore, acceptHMRUpdate } from 'pinia'
import { apiGet } from '@/api/client'
import type { AppInfo, RepositoryReason } from '@/api/types'
import { useTerminalStore } from '@/stores/terminal-store'
import { errorMessage } from '@/utils/error-message'
import { singleFlight } from '@/utils/single-flight'

export const useAppInfoStore = defineStore('appInfo', () => {
  const version = ref<string | null>(null)
  const loading = ref(false)
  const initialized = ref(false)
  const error = ref<string | null>(null)
  // Mode of the server (ADR 0138). The mode with a repository is the default until the answer comes.
  const repositoryReason = ref<RepositoryReason | null>(null)
  const repositoryAvailable = computed(() => repositoryReason.value === null)

  const fetchInfo = singleFlight(async () => {
    loading.value = true
    error.value = null

    try {
      const info = await apiGet<AppInfo>('/api/app-info')
      version.value = info.version
      repositoryReason.value = info.repository?.reason ?? null
      useTerminalStore().init(info.terminal?.available)
    } catch (err) {
      version.value = null
      error.value = errorMessage(err)
    } finally {
      loading.value = false
      initialized.value = true
    }
  })

  /** Resolves when the mode of the server is known. */
  async function ready() {
    if (!initialized.value) await fetchInfo()
  }

  return {
    version,
    loading,
    initialized,
    error,
    repositoryReason,
    repositoryAvailable,
    fetchInfo,
    ready
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAppInfoStore, import.meta.hot))
}

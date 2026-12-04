import type { Ref } from 'vue'
import { DEFAULT_VALIDATOR_ROLE } from '@/api/types'
import { useDefaultRoleTemplate } from '@/composables/use-default-role-template'

/** A default is only an initial choice; a late read must not replace user input. */
export function useDefaultValidator(open: Ref<boolean>) {
  return useDefaultRoleTemplate(open, DEFAULT_VALIDATOR_ROLE)
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shallowRef } from 'vue'
import { useWikiTargetOptions } from '@/composables/wiki/use-wiki-target-options'
import type { Wiki } from '@/api/types'

function wiki(id: string, name: string): Wiki {
  return { id, name } as unknown as Wiki
}

test('wiki target options accept values, refs and getters', () => {
  const alpha = wiki('alpha', 'Alpha')
  const beta = wiki('beta', 'Beta')
  const expected = [{ label: 'Alpha', value: 'alpha' }]

  assert.deepEqual(useWikiTargetOptions([alpha]).value, expected)

  const wikis = shallowRef([alpha])
  const options = useWikiTargetOptions(wikis)
  assert.deepEqual(options.value, expected)

  wikis.value = [beta]
  assert.deepEqual(options.value, [{ label: 'Beta', value: 'beta' }])

  const fromGetter = useWikiTargetOptions(() => wikis.value)
  assert.deepEqual(fromGetter.value, [{ label: 'Beta', value: 'beta' }])
})

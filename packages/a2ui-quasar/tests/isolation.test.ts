import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, dirname, relative } from 'node:path'
import { safeHttpUrl } from '../src/url-policy.ts'
import { classifyImage } from '../src/media-policy.ts'
test('shared URL examples', async () => {
  const examples = JSON.parse(
    await readFile(new URL('./urls.json', import.meta.url), 'utf8')
  )
  for (const example of examples) {
    assert.equal(Boolean(safeHttpUrl(example.url)), example.link, example.url)
    assert.equal(
      classifyImage(example.url)?.kind ?? null,
      example.image,
      example.url
    )
  }
})
test('source imports stay within the package and headless APIs', async () => {
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  async function visit(directory: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) {
        await visit(path)
        continue
      }
      if (!/\.(ts|vue)$/.test(path)) continue
      const text = await readFile(path, 'utf8')
      for (const match of text.matchAll(
        /import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g
      )) {
        const [, names, source] = match
        assert.ok(!source.startsWith('@/') && !source.startsWith('src/'), path)
        if (source.startsWith('.')) {
          assert.ok(
            !relative(root, resolve(dirname(path), source)).startsWith('..'),
            path
          )
        }
        assert.ok(
          !/^@a2ui\/web_core(?:$|\/v1_0|\/universal)/.test(source),
          path
        )
        if (source === '@a2ui/web_core/catalogs/basic/v1') {
          assert.ok(
            !/\b(?:basicCatalog|A2ui\w*|markdown|injectBasicCatalogStyles)\b/.test(
              names
            ),
            path
          )
        }
      }
    }
  }
  await visit(root)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  planMerge,
  WikiMergeError,
  type WikiMergePage
} from '../../../src/shared/wiki/merge.ts'

function page(
  slug: string,
  body: string,
  extra: Partial<WikiMergePage> = {}
): WikiMergePage {
  return {
    slug,
    title: slug.toUpperCase(),
    type: 'concept',
    tags: [],
    sources: ['src'],
    body,
    ...extra
  }
}

test('merge keeps every block and unions tags and sources', () => {
  const plan = planMerge({
    target: page('a', 'Alpha text.\n', { tags: ['x'], sources: ['s1'] }),
    from: [
      page('b', 'Beta text.\n', { tags: ['x', 'y'], sources: ['s1', 's2'] }),
      page('c', 'Gamma text.\n')
    ],
    others: []
  })
  assert.equal(
    plan.merged.body,
    'Alpha text.\n\n## B\n\nBeta text.\n\n## C\n\nGamma text.\n'
  )
  assert.deepEqual(plan.merged.tags, ['x', 'y'])
  assert.deepEqual(plan.merged.sources, ['s1', 's2', 'src'])
})

test('merge retargets links with alias and heading and leaves code alone', () => {
  const plan = planMerge({
    target: page('a', 'Intro.\n'),
    from: [page('b', '## Setup\n\nSteps.\n')],
    others: [
      {
        slug: 'p',
        body: 'See [[b]], [[b|label]], [[b#Setup|label]] and `[[b]]` and \\[[b]].\n\n```\n[[b]]\n```\n'
      },
      { slug: 'q', body: 'No links here.\n' }
    ]
  })
  assert.equal(
    plan.rewrites.get('p'),
    'See [[a]], [[a|label]], [[a#Setup|label]] and `[[b]]` and \\[[b]].\n\n```\n[[b]]\n```\n'
  )
  assert.equal(plan.rewrites.has('q'), false)
  assert.equal(plan.rewrittenLinks, 3)
})

test('merge removes self links only from See Also', () => {
  const plan = planMerge({
    target: page('a', 'About [[b]].\n\n## See Also\n\n- [[b]]\n- [[z]]\n'),
    from: [page('b', 'Beta.\n\n## See Also\n\n- [[a]]\n')],
    others: []
  })
  // The prose link to the merged page becomes a self link and stays.
  assert.match(plan.merged.body, /About \[\[a\]\]\./)
  assert.match(plan.merged.body, /## See Also\n\n- \[\[z\]\]/)
  assert.doesNotMatch(plan.merged.body, /- \[\[a\]\]/)
  // The See Also section of the moved page had only the self link, so it goes.
  assert.equal(plan.merged.body.match(/## See Also/g)?.length, 1)
})

test('merge refuses missing and ambiguous anchors', () => {
  assert.throws(
    () =>
      planMerge({
        target: page('a', 'x\n'),
        from: [page('b', 'y\n')],
        others: [{ slug: 'p', body: '[[b#Gone]]' }]
      }),
    (error: unknown) =>
      error instanceof WikiMergeError &&
      /no matching heading/.test(error.message)
  )
  assert.throws(
    () =>
      planMerge({
        target: page('a', '## Setup\n\nx\n'),
        from: [page('b', '## Setup\n\ny\n')],
        others: [{ slug: 'p', body: '[[b#Setup]]' }]
      }),
    (error: unknown) =>
      error instanceof WikiMergeError && /ambiguous/.test(error.message)
  )
  // Duplicate headings are harmless when no link uses the anchor.
  assert.doesNotThrow(() =>
    planMerge({
      target: page('a', '## Setup\n\nx\n'),
      from: [page('b', '## Setup\n\ny\n')],
      others: [{ slug: 'p', body: '[[b]]' }]
    })
  )
})

function bad(input: Parameters<typeof planMerge>[0]) {
  assert.throws(() => planMerge(input), WikiMergeError)
}

test('merge refuses source pages, other types and bad lists', () => {
  bad({ target: page('a', 'x'), from: [], others: [] })
  bad({ target: page('a', 'x'), from: [page('a', 'y')], others: [] })
  bad({
    target: page('a', 'x'),
    from: [page('b', 'y'), page('b', 'z')],
    others: []
  })
  bad({
    target: page('a', 'x'),
    from: [page('b', 'y', { type: 'entity' })],
    others: []
  })
  bad({
    target: page('a', 'x', { type: 'source' }),
    from: [page('b', 'y', { type: 'source' })],
    others: []
  })
})

test('merge preserves See Also examples inside fenced code', () => {
  const example = '```md\n## See Also\n\n- [[a]]\n```\n'
  const plan = planMerge({
    target: page('a', example),
    from: [page('b', 'Beta.\n\n## See Also\n\n' + example + '\n- [[a]]\n')],
    others: []
  })
  assert.equal(
    plan.merged.body,
    example.trimEnd() + '\n\n## B\n\nBeta.\n\n## See Also\n\n' + example
  )
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyStructuralEdit,
  WikiStructuralEditError,
  type WikiStructuralEdit
} from '../../../src/shared/wiki/structural-edit.ts'

type ReplaceLink = Extract<WikiStructuralEdit, { kind: 'replace_link' }>

const EXISTING = new Set(['alpha', 'beta', 'gamma'])

function replace(
  body: string,
  token: string,
  replacement: string,
  at = body.indexOf(token)
): ReplaceLink {
  return {
    kind: 'replace_link',
    start: at,
    end: at + token.length,
    expected: token,
    replacement
  }
}

test('replace_link changes only the target of a broken link', () => {
  const body = 'Intro [[alhpa|Alpha]] and `[[alhpa]]` end.'
  const next = applyStructuralEdit(
    body,
    replace(body, '[[alhpa|Alpha]]', '[[alpha|Alpha]]'),
    'page',
    EXISTING
  )
  assert.equal(next, 'Intro [[alpha|Alpha]] and `[[alhpa]]` end.')
})

test('replace_link rejects every edit outside its allowlist', () => {
  const body = 'See [[alhpa#Top|Alpha]] and [[beta]].'
  const bad = (edit: WikiStructuralEdit, message: RegExp) =>
    assert.throws(
      () => applyStructuralEdit(body, edit, 'page', EXISTING),
      error =>
        error instanceof WikiStructuralEditError && message.test(error.message)
    )
  // A stale range, a wrong guard text and a range inside code or prose.
  bad(
    {
      ...replace(body, '[[alhpa#Top|Alpha]]', '[[alpha#Top|Alpha]]'),
      start: 1
    },
    /not the expected link/
  )
  bad(
    {
      ...replace(body, '[[alhpa#Top|Alpha]]', '[[alpha#Top|Alpha]]'),
      expected: '[[other]]'
    },
    /not the expected link/
  )
  // A valid link is not broken, so the server does not let the model retarget it.
  bad(replace(body, '[[beta]]', '[[gamma]]'), /not broken/)
  // Prose, a label or a heading may not change.
  bad(
    replace(body, '[[alhpa#Top|Alpha]]', 'plain text'),
    /exactly one wiki link/
  )
  bad(
    replace(body, '[[alhpa#Top|Alpha]]', '[[alpha#Top|Changed]]'),
    /label and heading/
  )
  bad(
    replace(body, '[[alhpa#Top|Alpha]]', '[[alpha|Alpha]]'),
    /label and heading/
  )
  bad(
    replace(body, '[[alhpa#Top|Alpha]]', '[[alpha#Top|Alpha]] extra'),
    /exactly one wiki link/
  )
  // A target must exist.
  bad(
    replace(body, '[[alhpa#Top|Alpha]]', '[[nowhere#Top|Alpha]]'),
    /does not exist/
  )
})

test('add_see_also appends a section or extends the existing one', () => {
  const plain = 'Text.\n'
  assert.equal(
    applyStructuralEdit(
      plain,
      { kind: 'add_see_also', targets: ['alpha', 'beta'] },
      'page',
      EXISTING
    ),
    'Text.\n\n## See Also\n\n- [[alpha]]\n- [[beta]]\n'
  )
  const withSection =
    'Text.\n\n## See Also\n\n- [[alpha]]\n\n## Notes\n\nMore.\n'
  assert.equal(
    applyStructuralEdit(
      withSection,
      { kind: 'add_see_also', targets: ['beta'] },
      'page',
      EXISTING
    ),
    'Text.\n\n## See Also\n\n- [[alpha]]\n- [[beta]]\n\n## Notes\n\nMore.\n'
  )
})

test('add_see_also refuses self links, duplicates, unknown pages and floods', () => {
  const bad = (targets: string[], body = 'Text [[alpha]].\n') =>
    assert.throws(
      () =>
        applyStructuralEdit(
          body,
          { kind: 'add_see_also', targets },
          'page',
          new Set([...EXISTING, 'page'])
        ),
      WikiStructuralEditError
    )
  bad([])
  bad(['page'])
  bad(['alpha'])
  bad(['missing'])
  bad(Array.from({ length: 21 }, (_, index) => `p${index}`))
})

test('add_see_also ignores headings inside fenced examples', () => {
  const example = '```md\n## See Also\n\n- [[gamma]]\n```\n'
  assert.equal(
    applyStructuralEdit(
      example,
      { kind: 'add_see_also', targets: ['alpha'] },
      'page',
      EXISTING
    ),
    example.trimEnd() + '\n\n## See Also\n\n- [[alpha]]\n'
  )
  const body = '## See Also\n\n' + example + '\n## Notes\n\nText.\n'
  assert.equal(
    applyStructuralEdit(
      body,
      { kind: 'add_see_also', targets: ['alpha'] },
      'page',
      EXISTING
    ),
    '## See Also\n\n' + example + '- [[alpha]]\n\n## Notes\n\nText.\n'
  )
})

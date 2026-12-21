import { test } from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import { getValue } from '@a2ui/web_core/reactivity'
import type { ComponentNode } from '@a2ui/web_core/resolution'
import { createA2uiSurfaceController } from '../../../../packages/a2ui-quasar/src/controller.ts'
import {
  AGENT_REASON_MAX,
  AGENT_TEXT_MAX_LINES,
  limitAgentText,
  limitLine,
  plainText
} from '@/utils/system-requests/text'
import {
  AGENT_CHOICE_ACTIONS,
  buildAgentChoice,
  readAgentChoice
} from '@/utils/system-requests/agent-choice'
import {
  WIKI_TARGETS_ACTIONS,
  buildWikiTargets,
  readWikiTargets
} from '@/utils/system-requests/wiki-targets'
import {
  LIFECYCLE_ACTIONS,
  LIFECYCLE_TITLES_SHOWN,
  buildLifecycleAction,
  readLifecycleConfirmed,
  type LifecycleLabels
} from '@/utils/system-requests/lifecycle-action'
import { buildWikiAnswer } from '@/utils/system-requests/wiki-answer'
import {
  SystemRequestNotConfirmedError,
  SystemRequestStaleError,
  optionsKey
} from '@/utils/system-requests/surface'
import type { ProcessableMessagePayload } from '@tequila99/a2ui-quasar'

const CHOICE_LABELS = {
  agent: 'Agent',
  start: 'Start',
  reject: 'Reject',
  pick: 'Pick an agent'
}
const LIFECYCLE_LABELS: LifecycleLabels = {
  verdict: 'Validator',
  reason: 'Text from the agent',
  documents: 'Documents',
  more: 'and more',
  blocked: 'Blocked',
  confirm: 'Confirm scope',
  approve: 'Allow',
  reject: 'Reject',
  open: 'Open',
  pick: 'Confirm first'
}
const TARGET_LABELS = {
  title: 'Targets',
  targets: 'Wikis',
  reason: 'Text from the agent',
  newWiki: 'New wiki from the agent',
  confirm: 'Confirm',
  openNewWiki: 'Create a wiki',
  cancel: 'Cancel',
  pick: 'Pick a wiki'
}

/** Characters of all lines, as the limit counts them. */
const total = (lines: string[]) =>
  lines.reduce((sum, line) => sum + Array.from(line).length, 0)
const markdown = new MarkdownIt({ html: false, linkify: false })

/** Puts messages into a real controller and returns the nodes of the root. */
function mount(messages: unknown[]) {
  const errors: unknown[] = []
  const actions: { name: string; context: Record<string, unknown> }[] = []
  const controller = createA2uiSurfaceController({
    onAction: payload => {
      actions.push({
        name: payload.name,
        context: payload.context
      })
    },
    onError: error => errors.push(error)
  })
  controller.applySnapshot(messages as ProcessableMessagePayload)
  const root = getValue(controller.resolver('request')!.rootNode)!
  const byId = new Map<string, ComponentNode>()
  const walk = (node: ComponentNode) => {
    byId.set(node.componentId, node)
    const props = getValue(node.props)
    const children = (props.children ?? []) as ComponentNode[]
    for (const child of children) walk(child)
    const child = props.child as ComponentNode | undefined
    if (child && typeof child === 'object' && 'componentId' in child) {
      walk(child)
    }
  }
  walk(root)
  return { controller, errors, actions, byId }
}

test('external text cannot become Markdown, a link or HTML', () => {
  const hostile =
    '[click](https://evil.example) <script>x</script> **bold** # h'
  const html = markdown.render(plainText(hostile))
  assert.doesNotMatch(html, /<a |<script|<strong|<h1/)
  assert.match(html, /\[click\]\(https:\/\/evil\.example\)/)
  assert.equal(plainText('a\u0007b‮c'), 'abc')
})

test('agent text is cut by characters and lines', () => {
  const long = limitAgentText(
    'x'.repeat(AGENT_REASON_MAX + 50),
    AGENT_REASON_MAX
  )
  assert.equal(long.length, 1)
  assert.equal(long[0]!.length, AGENT_REASON_MAX)
  assert.ok(long[0]!.endsWith('…'))
  const many = limitAgentText(
    Array.from({ length: 20 }, (_, index) => `line ${index}`).join('\n'),
    AGENT_REASON_MAX
  )
  assert.equal(many.length, AGENT_TEXT_MAX_LINES)
  assert.ok(many.at(-1)!.endsWith('…'))
  assert.deepEqual(limitAgentText('a\n\n  b  \n', 100), ['a', 'b'])
  assert.equal(limitLine('a'.repeat(100), 80).length, 80)
})

test('the agent text limit counts the ellipsis and splits no character', () => {
  const exact = limitAgentText('x'.repeat(AGENT_REASON_MAX), AGENT_REASON_MAX)
  assert.deepEqual(exact, ['x'.repeat(AGENT_REASON_MAX)])
  const full = limitAgentText(
    `${'x'.repeat(AGENT_REASON_MAX)}\nmore`,
    AGENT_REASON_MAX
  )
  assert.equal(total(full), AGENT_REASON_MAX)
  assert.ok(full.at(-1)!.endsWith('…'))
  const emoji = limitAgentText(
    '😀'.repeat(AGENT_REASON_MAX + 5),
    AGENT_REASON_MAX
  )
  assert.equal(total(emoji), AGENT_REASON_MAX)
  assert.equal(emoji[0]!.includes('\ufffd'), false)
  assert.equal(Array.from(limitLine('😀'.repeat(100), 80)).length, 80)
})

test('the agent choice blocks start until an agent is picked', async () => {
  const options = [
    { value: 'template:t1', label: 'Template' },
    { value: 'preset:p1', label: 'Preset' }
  ]
  const { messages } = buildAgentChoice({
    options,
    selected: null,
    info: ['Package 1 v2'],
    labels: CHOICE_LABELS
  })
  const view = mount(messages)
  assert.deepEqual(view.errors, [])
  const start = view.byId.get('start')!
  const picker = view.byId.get('picker')!
  assert.equal(getValue(start.props).isValid, false)
  ;(getValue(picker.props).value as { set(v: string[]): void }).set([
    'preset:p1'
  ])
  assert.equal(getValue(start.props).isValid, true)
  await view.controller.activate(getValue(start.props).action)
  assert.equal(view.actions[0]?.name, AGENT_CHOICE_ACTIONS.start)
  assert.equal(readAgentChoice(view.actions[0].context, options), 'preset:p1')
  assert.throws(
    () => readAgentChoice({ choice: ['preset:gone'] }, options),
    SystemRequestStaleError
  )
  view.controller.dispose()
})

test('a preselected agent enables start at once', () => {
  const { messages } = buildAgentChoice({
    options: [{ value: 'preset:p1', label: 'Preset' }],
    selected: 'preset:p1',
    info: [],
    labels: CHOICE_LABELS
  })
  const view = mount(messages)
  assert.equal(getValue(view.byId.get('start')!.props).isValid, true)
  view.controller.dispose()
})

test('the agent choice key follows the options only', () => {
  const a = { value: 'preset:a', label: 'A' }
  const b = { value: 'preset:b', label: 'B' }
  assert.equal(optionsKey([a, b]), optionsKey([{ ...a }, { ...b }]))
  assert.notEqual(optionsKey([a]), optionsKey([a, b]))
})

test('the targets card selects several wikis and puts agent text apart', async () => {
  const options = [
    { value: 'w1', label: 'One' },
    { value: 'w2', label: 'Two' }
  ]
  const { messages } = buildWikiTargets({
    options,
    selected: ['w1', 'gone'],
    reason: '[x](https://evil.example)\nsecond',
    newWikiName: 'New <b>wiki</b>',
    labels: TARGET_LABELS
  })
  const view = mount(messages)
  assert.deepEqual(view.errors, [])
  assert.ok(view.byId.has('reason') && view.byId.has('newWiki'))
  const confirm = view.byId.get('confirm')!
  const picker = view.byId.get('picker')!
  const model = getValue(picker.props).value as { set(v: string[]): void }
  assert.equal(getValue(confirm.props).isValid, true)
  model.set([])
  assert.equal(getValue(confirm.props).isValid, false)
  model.set(['w1', 'w2'])
  await view.controller.activate(getValue(confirm.props).action)
  assert.equal(view.actions[0]?.name, WIKI_TARGETS_ACTIONS.confirm)
  assert.deepEqual(readWikiTargets(view.actions[0].context, options), [
    'w1',
    'w2'
  ])
  assert.throws(
    () => readWikiTargets({ targets: [] }, options),
    SystemRequestStaleError
  )
  assert.throws(
    () => readWikiTargets({ targets: ['w1', 'w9'] }, options),
    SystemRequestStaleError
  )
  assert.equal(optionsKey(options), 'w1\nw2')
  view.controller.dispose()
})

test('the targets card without agent text has no agent area', () => {
  const { messages } = buildWikiTargets({
    options: [{ value: 'w1', label: 'One' }],
    selected: [],
    reason: '   ',
    newWikiName: null,
    labels: TARGET_LABELS
  })
  const view = mount(messages)
  assert.equal(view.byId.has('reason'), false)
  assert.equal(view.byId.has('openNewWiki'), false)
  assert.equal(getValue(view.byId.get('confirm')!.props).isValid, false)
  view.controller.dispose()
})

test('the answer card needs a wiki before it saves', () => {
  const { messages } = buildWikiAnswer({
    options: [{ value: 'w1', label: 'One' }],
    selected: [],
    labels: { title: 'Save', targets: 'Wikis', save: 'Save', pick: 'Pick' }
  })
  const view = mount(messages)
  assert.deepEqual(view.errors, [])
  assert.equal(getValue(view.byId.get('save')!.props).isValid, false)
  view.controller.dispose()
})

function lifecycle(count: number, problem: string | null = null) {
  return buildLifecycleAction({
    command: 'archive',
    verdict: 'pass',
    reason: 'Close **the** task',
    documents: Array.from({ length: count }, (_, index) => ({
      title: index === 0 ? '[x](http://e.com)' : `Doc ${index}`,
      status: 'archived'
    })),
    problem,
    labels: LIFECYCLE_LABELS
  })
}

test('the lifecycle card blocks approve until the scope is confirmed', async () => {
  const view = mount(lifecycle(2).messages)
  assert.deepEqual(view.errors, [])
  const approve = view.byId.get(LIFECYCLE_ACTIONS.approve)!
  const picker = view.byId.get('confirm')!
  assert.equal(getValue(approve.props).isValid, false)
  ;(getValue(picker.props).value as { set(v: string[]): void }).set([
    'confirmed'
  ])
  assert.equal(getValue(approve.props).isValid, true)
  await view.controller.activate(getValue(approve.props).action)
  assert.equal(view.actions[0]?.name, LIFECYCLE_ACTIONS.approve)
  assert.doesNotThrow(() => readLifecycleConfirmed(view.actions[0]!.context))
  assert.throws(
    () => readLifecycleConfirmed({ confirmed: [] }),
    SystemRequestNotConfirmedError
  )
  assert.throws(
    () => readLifecycleConfirmed({}),
    SystemRequestNotConfirmedError
  )
  view.controller.dispose()
})

test('the lifecycle card lists a few titles, counts the rest and escapes Markdown', () => {
  const view = mount(lifecycle(24).messages)
  const lines = [...view.byId.keys()].filter(id => /^doc\d+$/.test(id))
  assert.equal(lines.length, LIFECYCLE_TITLES_SHOWN)
  assert.ok(view.byId.has('more'))
  const first = String(getValue(view.byId.get('doc0')!.props).text)
  assert.equal(markdown.render(first).includes('<a '), false)
  assert.equal(view.byId.has('more'), true)
  view.controller.dispose()
  const few = mount(lifecycle(0).messages)
  assert.equal(few.byId.has('more'), false)
  few.controller.dispose()
})

test('a blocked lifecycle card has no approve button but keeps reject and open', () => {
  const view = mount(lifecycle(1, 'Version moved').messages)
  assert.equal(view.byId.has(LIFECYCLE_ACTIONS.approve), false)
  assert.equal(view.byId.has('confirm'), false)
  assert.ok(view.byId.has(LIFECYCLE_ACTIONS.reject))
  assert.ok(view.byId.has(LIFECYCLE_ACTIONS.open))
  view.controller.dispose()
})

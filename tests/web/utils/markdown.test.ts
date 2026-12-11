import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  renderMarkdown,
  markdownText,
  sameMarkdownContent,
  startsLikeListMarker,
  hasUnsupportedMarkdownImages,
  normalizeBareUrlEscapes,
  normalizeNoteEmptyParagraphs
} from '@/utils/markdown'

test('renders basic markdown', () => {
  const html = renderMarkdown('**bold** and `code`\n\n- a\n- b')
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<code>code<\/code>/)
  assert.match(html, /<li>a<\/li>/)
})

test('raw HTML from the agent is escaped, not rendered', () => {
  const html = renderMarkdown(
    '<script>alert(1)</script><img src=x onerror=alert(1)>'
  )
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /<img/i)
  assert.match(html, /&lt;script&gt;/)
})

test('javascript: and data: links are not turned into links', () => {
  for (const url of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html;base64,AAAA',
    'vbscript:x'
  ]) {
    assert.doesNotMatch(renderMarkdown(`[x](${url})`), /<a /i, url)
  }
})

test('http links open in a new tab without opener access', () => {
  const html = renderMarkdown('[x](https://example.com)')
  assert.match(html, /href="https:\/\/example\.com"/)
  assert.match(html, /target="_blank"/)
  assert.match(html, /rel="noopener noreferrer"/)
})

test('images are not rendered (no remote loads chosen by the agent)', () => {
  assert.doesNotMatch(
    renderMarkdown('![x](https://evil.example/p.png)'),
    /<img/i
  )
})

test('link titles use delegated tooltip data with escaped text', () => {
  const html = renderMarkdown("[x](https://example.com 'A & <B>')")
  assert.match(html, /data-tooltip="A &amp; &lt;B&gt;"/)
  assert.doesNotMatch(html, /\stitle=/)
})

test('code copy controls use delegated tooltips and escape labels', () => {
  const html = renderMarkdown('```ts\nconst x = 1\n```', {
    copyLabel: 'Copy "code" <x>'
  })
  assert.match(html, /data-tooltip="Copy &quot;code&quot; &lt;x&gt;"/)
  assert.doesNotMatch(html, /\stitle=/)
})

test('note heading anchors use visible text, disambiguate duplicates and reset on each render', () => {
  const source =
    '# **Hello** [world](https://example.com)\n\n# Hello world\n\n## Привет `мир`\n'
  const options = { headingAnchors: true }
  const first = renderMarkdown(source, options)
  assert.match(first, /id="hello-world"/)
  assert.match(first, /id="hello-world-1"/)
  assert.match(first, /id="привет-мир"/)
  assert.equal(renderMarkdown(source, options), first)
  assert.doesNotMatch(renderMarkdown(source), /id="hello-world"/)
})

test('visual normalization keeps Markdown meaning but unsupported content loss is detected', () => {
  assert.equal(sameMarkdownContent('- one\n- two\n', '* one\n* two\n'), true)
  assert.equal(
    sameMarkdownContent(
      '[Plan][plan]\n\n[plan]: ./plan.md "Title"\n',
      '[Plan](./plan.md "Title")\n'
    ),
    true
  )
  assert.equal(sameMarkdownContent('![diagram](./diagram.png)\n', ''), false)
  assert.equal(
    sameMarkdownContent(
      '```ts\nconst x = 1\n```\n',
      '```ts\nconst x = 2\n```\n'
    ),
    false
  )
  assert.equal(sameMarkdownContent('[link](../a.md)', '[link](../b.md)'), false)
})

test('remote images stay editable while unresolved local images use source mode', () => {
  assert.equal(
    hasUnsupportedMarkdownImages('![diagram](https://example.com/a.png)'),
    false
  )
  assert.equal(
    hasUnsupportedMarkdownImages('![diagram][pic]\n\n[pic]: ./a.png'),
    true
  )
  assert.equal(
    hasUnsupportedMarkdownImages('```md\n![diagram](./a.png)\n```'),
    false
  )
  assert.equal(hasUnsupportedMarkdownImages('`![diagram](./a.png)`'), false)
  assert.equal(hasUnsupportedMarkdownImages('\\![diagram](./a.png)'), false)
})

test('note empty-paragraph placeholders become blank lines while code and inline HTML stay intact', () => {
  const source =
    '# Title\n\n<br />\n\nText<br />next\n\n```html\n<br />\n```\n\n`<br />`\n'
  assert.equal(
    normalizeNoteEmptyParagraphs(source),
    '# Title\n\n\n\nText<br />next\n\n```html\n<br />\n```\n\n`<br />`\n'
  )
})

test('permanent local note attachments render and stay editable after reload', () => {
  const url = '/api/notes/assets/' + 'a'.repeat(64) + '.png'
  const source = `![image](${url})`
  assert.match(renderMarkdown(source), /<img src="\/api\/notes\/assets\//)
  assert.equal(hasUnsupportedMarkdownImages(source), false)
  assert.equal(sameMarkdownContent(source, 'image'), false)
  assert.doesNotMatch(
    renderMarkdown('![x](https://example.com/pixel.png)'),
    /<img/
  )
})

test('clipped article images preserve URLs, empty alt text and titles', () => {
  const source =
    '![](https://miro.medium.com/v2/resize:fit:1400/format:webp/1*A--hC5DgK7-jKIY4JQwcYw.png)'
  assert.equal(hasUnsupportedMarkdownImages(source), false)
  assert.equal(
    hasUnsupportedMarkdownImages(
      '![chart][image]\n\n[image]: https://example.com/chart.png "Chart"'
    ),
    false
  )
  assert.equal(
    hasUnsupportedMarkdownImages('![chart](HTTP://example.com/chart.png)'),
    false
  )
  assert.equal(sameMarkdownContent(source, source + '\n'), true)
  assert.equal(sameMarkdownContent(source, ''), false)
  assert.equal(
    sameMarkdownContent(source, source.replace('1400', '700')),
    false
  )
  assert.equal(
    hasUnsupportedMarkdownImages('![x](//example.com/chart.png)'),
    true
  )
  assert.equal(
    hasUnsupportedMarkdownImages('![x](data:image/png;base64,AAAA)'),
    true
  )
})

test('an autolink for a bare URL keeps the same content, other link changes do not', () => {
  assert.equal(
    sameMarkdownContent(
      'CLIENT_URL=http://localhost:5173\n\nproxy_pass http://localhost:5000;\n',
      'CLIENT_URL=<http://localhost:5173>\n\nproxy_pass <http://localhost:5000>;\n'
    ),
    true
  )
  assert.equal(
    sameMarkdownContent('[http://a.test](http://a.test)', '<http://a.test>'),
    true
  )
  assert.equal(
    sameMarkdownContent('[a](http://a.test)', '<http://a.test>'),
    false
  )
  assert.equal(
    sameMarkdownContent('see http://a.test', 'see <http://b.test>'),
    false
  )
  assert.equal(
    sameMarkdownContent('see http://a.test', 'see [x](http://a.test)'),
    false
  )
  assert.equal(sameMarkdownContent('see http://a.test', 'see'), false)
})

test('emphasis inside a self link matches the editor output with emphasis outside', () => {
  assert.equal(
    sameMarkdownContent(
      '[*https://t.me/a\\_b*](https://t.me/a_b)',
      '*<https://t.me/a_b>*'
    ),
    true
  )
  assert.equal(
    sameMarkdownContent(
      '[**http://a.test**](http://a.test)',
      '**<http://a.test>**'
    ),
    true
  )
  assert.equal(
    sameMarkdownContent('[*http://a.test*](http://a.test)', '<http://a.test>'),
    false
  )
  assert.equal(
    sameMarkdownContent(
      '[*http://a.test* x](http://a.test)',
      '*<http://a.test>*'
    ),
    false
  )
})

test('text that looks like a list marker is detected for escaping', () => {
  assert.equal(startsLikeListMarker('1. '), true)
  assert.equal(startsLikeListMarker('12) item'), true)
  assert.equal(startsLikeListMarker('v1. '), false)
  assert.equal(startsLikeListMarker('1.5 liters'), false)
  assert.equal(startsLikeListMarker('+ '), true)
  assert.equal(startsLikeListMarker('- item'), true)
  assert.equal(startsLikeListMarker('* '), true)
  assert.equal(startsLikeListMarker('+1 vote'), false)
  assert.equal(startsLikeListMarker('-5 degrees'), false)
})

test('visual link and emphasis nesting normalization preserves clipped article content', () => {
  const url =
    'https://github.com/moleculerjs/moleculer-examples/tree/master/03-typescript'
  assert.equal(
    sameMarkdownContent(
      `[*moleculer-examples repository*](${url})*.*`,
      `*[moleculer-examples repository](${url}).*`
    ),
    true
  )
  assert.equal(
    sameMarkdownContent(
      '[**example**](https://a.test)',
      '**[example](https://a.test)**'
    ),
    true
  )
  assert.equal(sameMarkdownContent('***example***', '**_example_**'), true)
  assert.equal(
    sameMarkdownContent(
      '[*example*](https://a.test)',
      '[example](https://a.test)'
    ),
    false
  )
  assert.equal(
    sameMarkdownContent(
      '[*example*](https://a.test)',
      '*[example](https://b.test)*'
    ),
    false
  )
  assert.equal(
    sameMarkdownContent(
      '[*example*](https://a.test "Title")',
      '*[example](https://a.test)*'
    ),
    false
  )
  assert.equal(
    sameMarkdownContent('[*example*](https://a.test)', '*example*'),
    false
  )
  assert.equal(sameMarkdownContent('*example* text', '*example text*'), false)
})

test('the clipped Moleculer article footer survives visual serialization', () => {
  const prefix =
    '*Code in this article was compiled with TypeScript 7.0 (*`*strict: true*`*) and run on Moleculer 0.15.2, Node.js 22 and NATS 2. The full example, including a* `*run.sh*` *that exercises both the dev and the production path, is in the* '
  const url =
    'https://github.com/moleculerjs/moleculer-examples/tree/master/03-typescript'
  assert.equal(
    sameMarkdownContent(
      prefix + `[*moleculer-examples repository*](${url})*.*`,
      prefix + `*[moleculer-examples repository](${url}).*\n`
    ),
    true
  )
})

test('a table is wrapped in a scroll box and keeps its own markup', () => {
  const table = '| A | B |\n| --- | --- |\n| 1 | 2 |'
  const html = renderMarkdown(`# Title\n\n${table}`, {
    headingAnchors: true,
    fileLink: href => href
  })
  assert.match(
    html,
    /<div class="md-table">\s*<table>[\s\S]*<\/table>\s*<\/div>/
  )
  assert.match(html, /<th>A<\/th>/)
  assert.match(html, /<td>1<\/td>/)
  assert.match(html, /<h1 id="title">/)
})

test('markdown without tables renders without a table wrapper', () => {
  assert.equal(
    renderMarkdown('# A\n\ntext\n\n- item'),
    '<h1>A</h1>\n<p>text</p>\n<ul>\n<li>item</li>\n</ul>\n'
  )
})

test('artifact rendering blocks even managed note images', () => {
  const source =
    '![secret](/api/notes/assets/' +
    'a'.repeat(64) +
    '.png)\n![external](https://example.com/image.png)'
  const html = renderMarkdown(source, { disableImages: true })
  assert.equal(html.includes('<img'), false)
  assert.ok(html.includes('secret'))
})

test('Markdown previews keep visible words and code without formatting or link destinations', () => {
  const source = [
    '# **Heading**',
    '',
    '> *Quoted* and ~~old~~ with `file_name.ts`.',
    '',
    '- [Read **this**][ref]',
    '- ![A diagram](https://example.com/image.png)',
    '',
    '```ts',
    'const pattern = "**literal**"',
    '```',
    '',
    '[ref]: https://example.com "Link title"'
  ].join('\n')
  assert.equal(
    markdownText(source),
    'Heading Quoted and old with file_name.ts. Read this A diagram const pattern = "**literal**"'
  )
  assert.equal(
    markdownText('a**bold**b &amp; \\*literal\\*'),
    'aboldb & *literal*'
  )
  assert.equal(markdownText('one\ntwo  \nthree'), 'one two three')
  assert.equal(markdownText('| A | B |\n|---|---|\n| C | D |'), 'A B C D')
  assert.equal(markdownText('---'), '')
})

test('clipping headings with literal emphasis markers survive visual escaping', () => {
  const source = '**  \nДва режима распределённой работы**'
  const serialized = '\\*\\*\\\nДва режима распределённой работы\\*\\*\n'
  assert.equal(sameMarkdownContent(source, serialized), true)
  assert.equal(
    sameMarkdownContent(source, serialized.replace('Два', 'Три')),
    false
  )
  assert.equal(
    sameMarkdownContent(source, '**Два режима распределённой работы**'),
    false
  )
  assert.equal(
    sameMarkdownContent('literal * and _', 'literal \\* and \\_'),
    true
  )
})

test('escaped clipping tool names and literal numbered paragraphs retain their content', () => {
  assert.equal(
    sameMarkdownContent(
      '1\\. Объединение памяти\n\n2\\. Распределение задач\n\n- parallel\\_tasks\n- batch\\_files\n',
      '1\\. Объединение памяти\n\n2\\. Распределение задач\n\n* parallel_tasks\n* batch_files\n'
    ),
    true
  )
  assert.equal(sameMarkdownContent('parallel\\_tasks', 'parallel_tasks'), true)
  assert.equal(sameMarkdownContent('parallel\\_tasks', 'parallelfiles'), false)
  assert.equal(sameMarkdownContent('1\\. Memory', '1. Memory'), false)
  assert.equal(sameMarkdownContent('\\*literal\\*', '*literal*'), false)
  assert.equal(
    sameMarkdownContent('```ts\nconst x = 1\n```', '```js\nconst x = 1\n```'),
    false
  )
})

test('wikilinks render only with a resolver and keep code, escapes and labels', () => {
  const source =
    'See [[alpha]], [[beta|Beta]] and [[gone#Part]]. `[[code]]` \\[[esc]]'
  assert.doesNotMatch(renderMarkdown(source), /wiki-link/)
  const html = renderMarkdown(source, {
    wikiLink: (target, heading) => ({
      href: `#/wiki/w/${target}${heading ? '?h=' + heading : ''}`,
      resolved: target !== 'gone'
    })
  })
  assert.match(
    html,
    /<a class="wiki-link" href="#\/wiki\/w\/alpha" data-wiki-target="alpha">alpha<\/a>/
  )
  assert.match(html, /data-wiki-target="beta">Beta<\/a>/)
  assert.match(
    html,
    /<a class="wiki-link wiki-link--broken" href="#\/wiki\/w\/gone\?h=Part" data-wiki-target="gone" data-wiki-heading="Part">gone#Part<\/a>/
  )
  assert.match(html, /<code>\[\[code\]\]<\/code>/)
  assert.match(html, /\[\[esc\]\]/)
  assert.doesNotMatch(html, /data-wiki-target="esc"/)
  const hostile = renderMarkdown('[[x|<img src=x onerror=alert(1)>]]', {
    wikiLink: () => ({ href: '#/"onclick="x', resolved: true })
  })
  assert.doesNotMatch(hostile, /<img/)
  assert.match(hostile, /href="#\/&quot;onclick=&quot;x"/)
})

test('a mailto link with its address as text equals the email autolink', () => {
  assert.equal(sameMarkdownContent('[a@b.ru](mailto:a@b.ru)', '<a@b.ru>'), true)
  assert.equal(sameMarkdownContent('[y](mailto:a@b.ru)', '<a@b.ru>'), false)
  assert.equal(
    sameMarkdownContent('[a@b.ru](mailto:c@d.ru)', '<a@b.ru>'),
    false
  )
  assert.equal(
    sameMarkdownContent('[a@b.ru](mailto:a@b.ru "t")', '<a@b.ru>'),
    false
  )
})

test('a mailto link with a trailing dot is not an autolink and stays rejected', () => {
  // CommonMark does not accept "<a@b.ru.>" as an autolink, so the link would be lost.
  assert.equal(
    sameMarkdownContent('[a@b.ru.](mailto:a@b.ru.)', '<a@b.ru.>'),
    false
  )
})

test('a block HTML tag after a list item equals the same tag after a blank line', () => {
  assert.equal(
    sameMarkdownContent(
      '- item\n<iframe src="x"></iframe>',
      '- item\n\n<iframe src="x"></iframe>'
    ),
    true
  )
  assert.equal(
    sameMarkdownContent(
      '- item\n<iframe src="x"></iframe>',
      '- item\n\n<iframe src="y"></iframe>'
    ),
    false
  )
})

test('inline HTML in text equals the same escaped text', () => {
  assert.equal(sameMarkdownContent('a <span> b', 'a \\<span> b'), true)
  assert.equal(sameMarkdownContent('a <span> b', 'a <div> b'), false)
})

test('an ordered list numbered again by the editor keeps its content (#209)', () => {
  assert.equal(
    sameMarkdownContent('1. a\n2. b\n4. c\n', '1. a\n2. b\n3. c\n'),
    true
  )
  assert.equal(
    sameMarkdownContent('1. a\n2. b\n4. c\n', '1. a\n2. b\n3. d\n'),
    false
  )
  // The list start is visible in the rendered list, so it still counts.
  assert.equal(sameMarkdownContent('3. a\n4. b\n', '1. a\n2. b\n'), false)
})

test('escapes inside bare URLs are removed outside code (#209)', () => {
  const source =
    '- https://gitlab.com/a/split\\_by\\_region/S\\_r.csv\n- www.a.test/x\\_y\n'
  const normalized = normalizeBareUrlEscapes(source)
  assert.equal(
    normalized,
    '- https://gitlab.com/a/split_by_region/S_r.csv\n- www.a.test/x_y\n'
  )
  assert.equal(sameMarkdownContent(source, normalized), true)
  // The editor writes a bare URL as an autolink with the same target.
  assert.equal(
    sameMarkdownContent(
      source,
      '* <https://gitlab.com/a/split_by_region/S_r.csv>\n* www.a.test/x_y\n'
    ),
    true
  )
  const unchanged = [
    // Text outside a URL keeps its escapes.
    'parallel\\_tasks and \\*text\\*',
    // A backslash in an explicit autolink is part of its target.
    '<https://a.test/x\\_y>',
    // A code span and a code block show the backslash.
    '`https://a.test/x\\_y`',
    '```\nhttps://a.test/x\\_y\n```',
    '    https://a.test/x\\_y',
    '<pre>\nhttps://a.test/x\\_y\n</pre>',
    // An escaped backslash is not an escape of the next character.
    'https://a.test/x\\\\y',
    // A reference definition in another block can make brackets a link.
    'https://a.test/\\[x\\]\n\n[x]: https://b.test',
    // Removing this escape would start emphasis, so the source stays.
    'https://a.test/\\_x\\_ y'
  ]
  for (const text of unchanged) {
    assert.equal(normalizeBareUrlEscapes(text), text, text)
  }
})

test('a link destination keeps its target after escapes are removed', () => {
  const source = '[file](https://a.test/x\\_y) and https://a.test/p\\_q'
  const normalized = normalizeBareUrlEscapes(source)
  assert.equal(
    normalized,
    '[file](https://a.test/x\\_y) and https://a.test/p_q'
  )
})

test('a bare URL in parentheses or after a code span loses its escapes', () => {
  assert.equal(
    normalizeBareUrlEscapes('Plain (https://a.test/x\\_y)'),
    'Plain (https://a.test/x_y)'
  )
  assert.equal(
    normalizeBareUrlEscapes(
      '`curl https://a.test/x\\_y` and https://a.test/p\\_q'
    ),
    '`curl https://a.test/x\\_y` and https://a.test/p_q'
  )
})

test('a URL that cannot lose its escapes does not stop other URLs', () => {
  assert.equal(
    normalizeBareUrlEscapes(
      'https://a.test/\\_x\\_ y and https://b.test/p\\_q\n\n- https://c.test/r\\_s'
    ),
    'https://a.test/\\_x\\_ y and https://b.test/p_q\n\n- https://c.test/r_s'
  )
  // A code span over two lines is found by the parse check.
  assert.equal(
    normalizeBareUrlEscapes(
      '`a\nhttps://a.test/x\\_y` and https://b.test/p\\_q'
    ),
    '`a\nhttps://a.test/x\\_y` and https://b.test/p_q'
  )
})

import MarkdownIt from 'markdown-it'
import createDOMPurify from 'dompurify'
// Agent text cannot create images or raw HTML.
const MARKDOWN = new MarkdownIt({ html: false, linkify: false }).disable(
  'image'
)
export function createTextSanitizer(
  window: Parameters<typeof createDOMPurify>[0]
) {
  const purifier = createDOMPurify(window)
  purifier.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href')
      if (href && /^https?:\/\//i.test(href)) {
        node.setAttribute('data-a2ui-href', href)
        node.setAttribute('role', 'link')
        node.setAttribute('tabindex', '0')
      }
      node.removeAttribute('href')
    }
  })
  return (value: string) =>
    purifier.sanitize(MARKDOWN.render(value), {
      FORBID_TAGS: ['img', 'style', 'script'],
      FORBID_ATTR: ['style'],
      ALLOWED_URI_REGEXP: /^https?:\/\//i
    })
}

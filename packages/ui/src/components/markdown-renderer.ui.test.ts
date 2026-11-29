import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import { MarkdownRenderer, type MarkdownRendererProps } from './markdown-renderer.ui'

const render = (props: typeof MarkdownRendererProps.Type) =>
  Effect.runPromise(HtmlServer.renderToHtml(MarkdownRenderer, props)).then(({ html }) => html)

describe('MarkdownRenderer', () => {
  test('draws the terminal prose with heading prefixes in the streaming wrapper', async () => {
    const html = await render({ content: '# Title\n\nSome **bold** text' })
    expect(html).toContain('class="prose-terminal pb-4"')
    expect(html).toContain(
      'class="space-y-4 whitespace-normal [&amp;&gt;*:first-child]:mt-0 [&amp;&gt;*:last-child]:mb-0"',
    )
    expect(html).toContain('<h1># Title</h1>')
    expect(html).toContain('<span class="font-semibold" data-streamdown="strong">bold</span>')
  })

  test('the pretty variant has no heading prefix', async () => {
    const html = await render({ content: '## Title', variant: 'pretty' })
    expect(html).toContain('class="prose-pretty pb-4"')
    expect(html).toContain('<h2>Title</h2>')
  })

  test('preserveSingleLineBreaks turns a soft break into a br', async () => {
    expect(await render({ content: 'a\nb', preserveSingleLineBreaks: true })).toContain('a<br>')
    expect(await render({ content: 'a\nb' })).not.toContain('<br>')
  })

  test('frontmatter is drawn as key and value pairs above the body', async () => {
    const html = await render({ content: '---\ntitle: Hi\ntags: [a, b]\n---\nBody' })
    expect(html).toContain('title:')
    expect(html).toContain('text-xs border border-border px-1.5 py-0.5 rounded')
    expect(html).toContain('<p>Body</p>')
  })

  test('code fences get the copy button and the highlighted block with the plain tokens first', async () => {
    const html = await render({ content: '```ts\nconst a = 1\n```' })
    expect(html).toContain('group relative sd-code-wrap')
    expect(html).toContain('aria-label="Copy code"')
    expect(html).toContain('data-streamdown="code-block"')
    expect(html).toContain('data-language="ts"')
    expect(html).toContain('const a = 1')
  })

  test('markdown the parser refuses shows as text instead of failing the message', async () => {
    const html = await render({ content: 'a <b>x</b> c\n\n- [ ] todo\n- [x] done\n\n[f](file:///tmp/x)' })
    expect(html).toContain('a &lt;b&gt;x&lt;/b&gt; c')
    expect(html).toContain('contains-task-list')
    expect(html).toContain('<input type="checkbox" disabled')
    expect(html).toContain('title="Blocked URL: undefined"')
  })

  test('absolute links go through harden and open in a new tab', async () => {
    const html = await render({ content: '[x](https://example.com)' })
    expect(html).toContain('href="https://example.com/"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  test('commented lines draw the comment-anchored render with source line numbers', async () => {
    const html = await render({
      content: '# One\n\nTwo\n\n- three',
      commentedLines: new Map([
        [1, [{ userId: 'u1', displayName: 'Anna Chen' }]],
        [3, [{ userId: 'u2', displayName: 'Bob Park' }]],
      ]),
      lineClickable: true,
    })
    expect(html).toContain('data-source-line="1"')
    expect(html).toContain('data-source-line="3"')
    expect(html).toContain('data-source-line="5"')
    expect(html).toContain('title="Anna Chen"')
    expect(html).not.toContain('space-y-4')
  })

  test('frontmatter lines are counted in the comment-anchored source line numbers', async () => {
    const html = await render({
      content: '---\ntitle: Hi\n---\n# One',
      commentedLines: new Map([[4, [{ userId: 'u1', displayName: 'Anna Chen' }]]]),
    })
    expect(html).toContain('data-source-line="4"')
  })
})

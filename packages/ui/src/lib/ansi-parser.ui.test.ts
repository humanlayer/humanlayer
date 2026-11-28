import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { AnsiText } from './ansi-parser.ui'

describe('AnsiText', () => {
  test('draws one span per segment, coloured only where a colour is set', async () => {
    const Demo = Html.component({ name: 'AnsiDemo', model: Schema.Struct({}), message: Schema.Never }).make({
      init: () => ({}),
      update: ($) => $.model,
      view: (h) => h.pre.children(AnsiText(h, { content: 'a \u001b[31mred\u001b[0m b' })),
    })
    const { html } = await Effect.runPromise(HtmlServer.renderToHtml(Demo, {}))
    expect(html).toContain('<span>a </span>')
    expect(html).toContain('<span style="color:var(--terminal-color-1)">red</span>')
    expect(html).toContain('<span> b</span>')
  })
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Node } from '@tiptap/core'
import { Schema } from 'effect'
import { ChevronRight } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'

// A frontmatter value: arrays as chips, objects as JSON, anything else as text.
// Call: `FrontmatterValue(h, { value })`.
export const FrontmatterValue = <Msg>(h: Html.H<Msg>, input: { readonly value: unknown }) => {
  const { value } = input
  if (Array.isArray(value)) {
    return h.span.class('flex flex-wrap gap-1').children(
      value.map((item, i) =>
        h.span
          .key(String(i))
          .class('text-xs border border-border px-1.5 py-0.5 rounded')
          .children(String(item)),
      ),
    )
  }
  if (typeof value === 'object' && value !== null) {
    return h.span.class('font-mono text-xs text-muted-foreground').children(JSON.stringify(value))
  }
  return h.span.class('text-foreground').children(String(value))
}

const FrontmatterBlockMessage = UiSchema.TaggedEnum({
  ToggledFrontmatter: {},
})

// The collapsible key/value block of the frontmatter node view, collapsed by default.
// It draws tiptap's `NodeViewWrapper` element itself. With no entries React drew nothing at all; this draws the empty wrapper (the node is only inserted when there is data).
// Call: `FrontmatterBlock(h, { props: { data: node.attrs.data ?? {} } })`.
export const FrontmatterBlock = Html.component({
  name: 'FrontmatterBlock',
  props: Schema.Struct({ data: opaque<Record<string, unknown>>() }),
  model: Schema.Struct({ expanded: Schema.Boolean }),
  message: FrontmatterBlockMessage,
}).make({
  init: () => ({ expanded: false }),
  update: {
    ToggledFrontmatter: ($) => $.evolve({ expanded: !$.model.expanded }),
  },
  view: (h, model) => {
    const entries = Object.entries(h.props.data)
    const wrapper = h.div.attrs({ 'data-node-view-wrapper': '' }).style({ whiteSpace: 'normal' })
    if (entries.length === 0) {
      return wrapper
    }

    return wrapper.children(
      h.div.class('mb-4 font-mono').children(
        h.button
          .attrs({ type: 'button' })
          .class('flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground py-1 cursor-pointer')
          .on('click', () => FrontmatterBlockMessage.ToggledFrontmatter())
          .children(
            Icon(h, 'ChevronRight', ChevronRight, {
              class: model.expanded ? 'h-3 w-3 transition-transform rotate-90' : 'h-3 w-3 transition-transform',
            }),
            h.span.children('frontmatter'),
            h.span.class('text-muted-foreground/60').children(`(${entries.length})`),
          ),
        model.expanded &&
          h.div.class('space-y-2 pb-3 pt-1').children(
            entries.map(([key, value]) =>
              h.div
                .key(key)
                .class('flex gap-2 text-sm items-baseline pl-4')
                .children(h.span.class('text-muted-foreground shrink-0').children(`${key}:`), FrontmatterValue(h, { value })),
            ),
          ),
      ),
    )
  },
})

export const FrontmatterNode = Node.create({
  name: 'frontmatter',
  group: 'block',
  atom: true,

  addOptions() {
    return { data: {} as Record<string, unknown> }
  },

  addAttributes() {
    return {
      data: {
        default: {},
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-frontmatter')
          try {
            return raw ? JSON.parse(raw) : {}
          } catch {
            return {}
          }
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-frontmatter': JSON.stringify(attributes.data ?? {}),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="frontmatter"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', { 'data-type': 'frontmatter', ...HTMLAttributes }, 0]
  },

  onCreate() {
    const data = this.options.data as Record<string, unknown>
    if (data && Object.keys(data).length > 0) {
      this.editor.commands.insertContentAt(0, {
        type: 'frontmatter',
        attrs: { data },
      })
    }
  },
})

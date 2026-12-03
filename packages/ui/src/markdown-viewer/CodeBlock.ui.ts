import { Command, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { Check, Copy } from 'lucide'
import { z } from 'zod'

import { Button } from '../components/button.ui'
import { MermaidDiagram } from '../components/mermaid-diagram.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/tooltip.ui'
import { Icon } from '../effect-ui/icon'

export function getForwardedDecorationClasses(className: string): string {
  // ProseMirror applies block focus to the node-view wrapper itself. Forwarding
  // it through React can leave the old code block focused until React rerenders.
  return className
    .split(/\s+/)
    .filter(name => name && name !== 'artifact-viewer-v2-block-focused')
    .join(' ')
}

const COPIED_RESET_DELAY = '2 seconds'

const CodeCopyButtonMessage = UiSchema.TaggedEnum({
  ClickedCopy: {},
  CompletedCopy: {},
  FailedCopy: {},
  ElapsedCopiedReset: {},
})

const CopyCode = Command.make('ui/CopyCodeBlock', { args: { code: Schema.String } }, ({ code }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(code)).pipe(
    Effect.match({
      onSuccess: () => CodeCopyButtonMessage.CompletedCopy(),
      onFailure: () => CodeCopyButtonMessage.FailedCopy(),
    }),
  ),
)

const WaitCopiedReset = Command.make('ui/WaitCodeBlockCopiedReset', {}, () =>
  Effect.sleep(COPIED_RESET_DELAY).pipe(Effect.as(CodeCopyButtonMessage.ElapsedCopiedReset())),
)

// The tooltip draws in place, inside `.tiptap`, so its `p` takes that stylesheet's margin and line height unless the classes above win.
// The copy button with local state, so a copy does not render the block again. The click's `stopPropagation()` is not reproduced: the kit's handlers cannot stop it.
export const CodeCopyButton = Html.component({
  name: 'CodeCopyButton',
  props: Schema.Struct({ code: Schema.String }),
  model: Schema.Struct({ copied: Schema.Boolean }),
  message: CodeCopyButtonMessage,
}).make({
  init: () => ({ copied: false }),
  update: {
    ClickedCopy: ($) => $.run(CopyCode.make({ code: $.props.code })),
    CompletedCopy: ($) => $.evolve({ copied: true }).run(WaitCopiedReset.make()),
    FailedCopy: ($) => $.model,
    ElapsedCopiedReset: ($) => $.evolve({ copied: false }),
  },
  view: (h, model) =>
    Tooltip(h, {
      key: 'copy',
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, {
            variant: 'ghost',
            size: 'icon',
            class:
              'absolute top-2 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10 touch:opacity-100 md:touch:opacity-0 md:touch:group-hover:opacity-100 bg-[var(--terminal-bg-alt)] hover:bg-[var(--terminal-bg-alt)]',
          })
            .on('click', CodeCopyButtonMessage.ClickedCopy())
            .attrs({ 'aria-label': 'Copy code' }),
        ).children(
          model.copied
            ? Icon(h, 'Check', Check, { class: 'h-3 w-3 text-success' })
            : Icon(h, 'Copy', Copy, { class: 'h-3 w-3' }),
          TooltipContent(h, tooltip, { children: [h.p.class('mb-0! leading-[inherit]!').children('Copy code')] }),
        ),
    }),
})

/** A custom renderer for a language: draws the code as the language's own view. */
export type CustomLanguageRendererUi = <Msg>(h: Html.H<Msg>, input: { readonly code: string }) => View.Input<Msg>

/** Map of language names to custom renderers (the port of `CustomLanguageRenderers`). */
export type CustomLanguageRenderersUi = ReadonlyMap<string, CustomLanguageRendererUi>

export interface DecorationAttributes {
  readonly class: string
  readonly style: Readonly<Record<string, string>> | undefined
  readonly data: Readonly<Record<string, string>>
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null

const attributesOfDecoration = (decoration: unknown): Readonly<Record<string, unknown>> => {
  if (!isRecord(decoration)) {
    return {}
  }
  const { type, spec } = decoration
  // ProseMirror's decoration structure varies, so several paths are tried.
  const candidates = [isRecord(type) ? type.attrs : undefined, isRecord(spec) ? spec.attrs : undefined, decoration.attrs]
  const found = candidates.find((candidate) => candidate !== undefined && candidate !== null && candidate !== false)
  return isRecord(found) ? found : {}
}

/** The class, style and data attributes ProseMirror's decorations put on the node view (`node`'s `decorations` prop). */
export const decorationAttributesOf = (decorations: ReadonlyArray<unknown> | undefined): DecorationAttributes => {
  let decoClass = ''
  let style: Record<string, string> | undefined
  const data: Record<string, string> = {}

  for (const decoration of decorations ?? []) {
    const attrs = attributesOfDecoration(decoration)

    if (attrs.class) {
      const forwardedClasses = getForwardedDecorationClasses(z.string().parse(attrs.class))
      if (forwardedClasses) {
        decoClass += ` ${forwardedClasses}`
      }
    }
    if (attrs.style) {
      // Parse CSS string like "--comment-color: #fbbf24" into a style object
      const styleObj: Record<string, string> = {}
      for (const part of String(attrs.style).split(';').filter(Boolean)) {
        const [key, val] = part.split(':').map((s) => s.trim())
        if (key && val) {
          styleObj[key] = val
        }
      }
      style = styleObj
    }
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) {
        data[k] = String(v)
      }
    }
  }

  return { class: decoClass, style, data }
}

// Tiptap's `NodeViewWrapper` renders a div with this attribute and style.
const nodeViewWrapper = <Msg>(h: Html.H<Msg>, deco: DecorationAttributes, className: string | undefined) => {
  const wrapper = h.div
    .attrs({ 'data-node-view-wrapper': '', ...deco.data })
    .style({ whiteSpace: 'normal', ...deco.style })
  return className ? wrapper.class(className) : wrapper
}

// The port of `createCodeBlockComponent(customRenderers)`'s component, as a view function:
// `CodeBlock(h, { language: node.attrs.language, text: node.textContent, decorations, customRenderers })`.
// Tiptap fills the `data-node-view-content` code element, as it filled `NodeViewContent`.
export const CodeBlock = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly language: string
    readonly text: string
    readonly decorations?: ReadonlyArray<unknown> | undefined
    readonly customRenderers?: CustomLanguageRenderersUi | undefined
  },
) => {
  const deco = decorationAttributesOf(input.decorations)
  const className = deco.class.trim() || undefined

  const renderCustom = input.customRenderers?.get(input.language)
  if (renderCustom) {
    return nodeViewWrapper(h, deco, className).children(renderCustom(h, { code: input.text.trim() }))
  }

  if (input.language === 'mermaid') {
    return nodeViewWrapper(h, deco, className).children(MermaidDiagram(h, { key: 'mermaid', props: { code: input.text } }))
  }

  return nodeViewWrapper(h, deco, `code-block rounded-none group${deco.class}`).children(
    h.div
      .attr('contenteditable', 'false')
      .children(CodeCopyButton(h, { key: 'copy', props: { code: input.text } })),
    h.pre.children(h.code.attrs({ 'data-node-view-content': '' }).style({ whiteSpace: 'pre-wrap' })),
  )
}

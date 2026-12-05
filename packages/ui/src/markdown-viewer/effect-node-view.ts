import type { Component, Renderer } from '@effect/ui'
import { BrowserHost, type Html } from '@effect/ui/html'
import { NodeView, type NodeViewRenderer, type NodeViewRendererProps } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Decoration, DecorationSource } from '@tiptap/pm/view'
import { Effect, Exit, Fiber, Scope } from 'effect'

type Mountable<Name extends string, Props, Model, Msg, Events, Loaders> = Component.Members<
  Name,
  Props,
  Model,
  Msg,
  Events,
  never,
  Html.Elements,
  Loaders
>

export interface EffectNodeViewConfig<Name extends string, Props, Model, Msg, Events, Loaders> {
  readonly component: Mountable<Name, Props, Model, Msg, Events, Loaders>
  readonly propsOf: (node: ProseMirrorNode, decorations: readonly Decoration[]) => Props
}

let nodeViewCount = 0

// The vanilla replacement of tiptap's `ReactNodeViewRenderer`: the host element, the `data-node-view-content` hand-off and the event/mutation rules are the ones `ReactNodeView` had; an @effect/ui component draws inside the host.
class EffectNodeView<Name extends string, Props, Model, Msg, Events, Loaders> extends NodeView<
  Mountable<Name, Props, Model, Msg, Events, Loaders>
> {
  private readonly host: HTMLElement
  private readonly contentElement: HTMLElement | null
  private readonly scope = Scope.makeUnsafe()
  private readonly observer: MutationObserver
  private readonly mounting: Fiber.Fiber<unknown>
  private readonly propsOf: (node: ProseMirrorNode, decorations: readonly Decoration[]) => Props
  private root: Renderer.Root<Model, Msg, Props> | undefined
  private latestProps: Props

  constructor(
    config: EffectNodeViewConfig<Name, Props, Model, Msg, Events, Loaders>,
    props: NodeViewRendererProps,
  ) {
    super(config.component, props)
    this.propsOf = config.propsOf
    this.latestProps = config.propsOf(this.node, this.decorations)

    this.host = document.createElement(this.node.isInline ? 'span' : 'div')
    this.host.className = `react-renderer node-${this.node.type.name}`

    if (this.node.isLeaf) {
      this.contentElement = null
    } else {
      const content = document.createElement(this.node.isInline ? 'span' : 'div')
      content.dataset.nodeViewContentReact = ''
      content.dataset.nodeViewWrapper = ''
      content.style.whiteSpace = 'inherit'
      this.contentElement = content
    }

    // The component renders after this constructor returns, and again when its branch changes: keep the editable content inside the current `[data-node-view-content]`.
    this.observer = new MutationObserver(() => this.attachContent())
    this.observer.observe(this.host, { childList: true, subtree: true })

    nodeViewCount += 1
    const key = `${this.node.type.name}-${nodeViewCount}`
    this.mounting = Effect.runFork(
      BrowserHost.mountEffect(config.component, this.latestProps, this.host, { head: false, key }).pipe(
        Scope.provide(this.scope),
        Effect.tap((mounted) =>
          Effect.sync(() => {
            this.root = mounted
            mounted.setProps(this.latestProps)
            this.attachContent()
          }),
        ),
      ),
    )
  }

  private attachContent() {
    const content = this.contentElement
    if (content === null) {
      return
    }
    const target = this.host.querySelector('[data-node-view-content]')
    if (target !== null && content.parentElement !== target) {
      target.removeAttribute('data-node-view-wrapper')
      target.appendChild(content)
    }
  }

  get dom() {
    return this.host
  }

  get contentDOM() {
    return this.contentElement
  }

  update(node: ProseMirrorNode, decorations: readonly Decoration[], innerDecorations: DecorationSource): boolean {
    if (node.type !== this.node.type) {
      return false
    }
    const unchanged = node === this.node && decorations === this.decorations
    this.node = node
    this.decorations = decorations
    this.innerDecorations = innerDecorations
    if (!unchanged) {
      this.latestProps = this.propsOf(node, decorations)
      this.root?.setProps(this.latestProps)
    }
    return true
  }

  destroy() {
    this.observer.disconnect()
    this.root = undefined
    Effect.runFork(Fiber.interrupt(this.mounting).pipe(Effect.andThen(Scope.close(this.scope, Exit.void))))
  }
}

/** A tiptap `addNodeView` result that draws the node with an @effect/ui component; `propsOf` maps the node and its decorations to the component's props. */
export const effectNodeViewRenderer =
  <Name extends string, Props, Model, Msg, Events, Loaders>(
    config: EffectNodeViewConfig<Name, Props, Model, Msg, Events, Loaders>,
  ): NodeViewRenderer =>
  (props) =>
    new EffectNodeView(config, props)

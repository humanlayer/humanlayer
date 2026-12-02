import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { ChevronRight, Copy, Folder, FolderGit2 } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Badge } from './badge.ui'
import { Collapsible, CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from './collapsible.ui'

/**
 * Presentation-agnostic node model for the Workspace sidebar tab. The wired
 * container derives this from a task's `workspace_state` snapshot (root first,
 * repos in config-declared order); the tree markup below is a private
 * rendering detail, so swapping the renderer (e.g. for Pierre Trees) or adding
 * per-node actions later changes only this file, not the data contract.
 */
export type WorkspaceTreeNode = {
  id: string
  label: string
  /** User-provided repo description; omitted lines render the path only (never fabricated). */
  description?: string
  /** Marks the default launch / config repo. */
  primary?: boolean
  kind: 'root' | 'repo'
}

export interface WorkspaceTabPureInput<Msg> {
  /** Workspace root first, then repos in config-declared order. */
  readonly nodes: ReadonlyArray<WorkspaceTreeNode>
  /** Pretty-printed workspace_state JSON for the raw-state disclosure. */
  readonly rawState: string
  /** The message a click on a row sends; rows render as buttons when given. */
  readonly onNodeClick?: ((node: WorkspaceTreeNode) => Msg) | undefined
  /** The message the copy button on the workspace root row sends. */
  readonly onCopyNode?: ((node: WorkspaceTreeNode) => Msg) | undefined
  /** App-owned content shown at the end of a repo row. */
  readonly renderRepoSuffix?: ((node: WorkspaceTreeNode) => View.Content<Msg, never> | undefined) | undefined
  /** App-owned content shown directly below a repo row. */
  readonly renderRepoDetails?: ((node: WorkspaceTreeNode) => View.Content<Msg, never> | undefined) | undefined
  readonly class?: string | undefined
  /** Needed when a view draws more than one. */
  readonly key?: string | undefined
}

const PrimaryBadge = <Msg>(h: Html.H<Msg>) =>
  Badge(h, {
    variant: 'outline',
    class: 'shrink-0 rounded-none px-1 py-0 text-[9px] leading-3 uppercase tracking-wide',
  })
    .style({
      borderColor: 'color-mix(in srgb, var(--terminal-success) 45%, transparent)',
      color: 'var(--terminal-success)',
    })
    .attrs({ title: 'Default launch / config repo' })
    .children('primary')

const WorkspaceCopyButton = <Msg>(h: Html.H<Msg>, node: WorkspaceTreeNode, onCopyNode: (node: WorkspaceTreeNode) => Msg) =>
  h.button
    .attrs({ type: 'button', 'aria-label': 'Copy workspace directory', title: 'Copy workspace directory' })
    .class('mt-0.5 shrink-0 cursor-pointer text-muted-foreground transition-colors hover:text-foreground')
    .on('click', () => onCopyNode(node))
    .children(Icon(h, 'Copy', Copy, { class: 'size-3.5', strokeWidth: 1.5 }))

const WorkspaceNodeRow = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly node: WorkspaceTreeNode
    readonly onNodeClick?: ((node: WorkspaceTreeNode) => Msg) | undefined
    readonly onCopyNode?: ((node: WorkspaceTreeNode) => Msg) | undefined
    readonly suffix?: View.Content<Msg, never> | undefined
  },
) => {
  const { node, onNodeClick, onCopyNode, suffix } = input
  const isRoot = node.kind === 'root'
  const content = [
    isRoot
      ? Icon(h, 'Folder', Folder, { class: cn('mt-0.5 size-3.5 shrink-0', 'text-accent'), strokeWidth: 1.5 })
      : Icon(h, 'FolderGit2', FolderGit2, {
          class: cn('mt-0.5 size-3.5 shrink-0', 'text-muted-foreground'),
          strokeWidth: 1.5,
        }),
    h.span
      .class('flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5')
      .children(
        h.span.class(cn('break-all', isRoot ? 'text-foreground' : 'text-accent')).children(node.label),
        node.primary && PrimaryBadge(h),
        node.description && h.span.class('min-w-0 text-xs text-muted-foreground').children(node.description),
      ),
  ]

  const copyButton = isRoot && onCopyNode ? WorkspaceCopyButton(h, node, onCopyNode) : undefined

  if (onNodeClick) {
    return h.div
      .class('flex w-full items-start gap-2')
      .children(
        h.button
          .attrs({ type: 'button' })
          .class(
            'flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left transition-colors hover:text-[var(--terminal-accent)]',
          )
          .on('click', () => onNodeClick(node))
          .children(content),
        suffix && h.span.class('ml-auto shrink-0').children(suffix),
        copyButton,
      )
  }
  return h.div
    .class('flex w-full items-start gap-2')
    .children(
      h.div.class('flex min-w-0 flex-1 items-start gap-2').children(content),
      suffix && h.span.class('ml-auto shrink-0').children(suffix),
      copyButton,
    )
}

// Call: `WorkspaceTabPure(h, { nodes, rawState, onNodeClick: (node) => Msg, onCopyNode: (node) => Msg, renderRepoSuffix: (node) => content, renderRepoDetails: (node) => content, class })`. The raw-state disclosure keeps its own open state.
export const WorkspaceTabPure = <Msg>(h: Html.H<Msg>, input: WorkspaceTabPureInput<Msg>) => {
  const { nodes, rawState, onNodeClick, onCopyNode, renderRepoSuffix, renderRepoDetails } = input
  const rootNode = nodes.find((node) => node.kind === 'root')
  const repoNodes = nodes.filter((node) => node.kind === 'repo')

  return h.div
    .class(cn('flex h-full min-h-0 flex-col overflow-y-auto font-mono text-sm', input.class))
    .children(
      rootNode && WorkspaceNodeRow(h, { node: rootNode, onNodeClick, onCopyNode }),
      h.ul
        .attrs({ 'aria-label': 'Workspace repositories' })
        .class(cn('flex flex-col gap-1.5', rootNode && 'mt-1.5 ml-[7px] border-l border-border/60 pl-3'))
        .children(
          repoNodes.map((node) =>
            h.li
              .key(node.id)
              .children(
                WorkspaceNodeRow(h, { node, onNodeClick, onCopyNode, suffix: renderRepoSuffix?.(node) }),
                renderRepoDetails?.(node),
              ),
          ),
        ),
      h.div
        .class('mt-4 border-t border-dashed border-border/60 pt-3 text-xs text-muted-foreground')
        .children(
          `${repoNodes.length} repos · skills & instruction files from each repo are loaded into every session in this task. Claude settings & MCP configuration follow the session's launch directory.`,
        ),
      Collapsible(h, {
        key: input.key,
        props: {},
        onEmit: { Toggled: () => undefined },
        view: (collapsible) =>
          CollapsibleRoot(collapsible, h.div.class('mt-3')).children(
            CollapsibleTrigger(
              collapsible,
              h.button.class(
                'group flex cursor-pointer items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground',
              ),
            ).children(
              Icon(h, 'ChevronRight', ChevronRight, {
                class: 'size-3 transition-transform duration-150 group-data-[state=open]:rotate-90',
              }),
              'Raw state',
            ),
            CollapsibleContent(collapsible, h.div)?.children(
              h.pre
                .class(
                  'mt-2 overflow-x-auto border border-border/60 bg-muted/30 p-2 text-[11px] leading-relaxed text-muted-foreground',
                )
                .children(h.code.children(rawState)),
            ),
          ),
      }),
    )
}

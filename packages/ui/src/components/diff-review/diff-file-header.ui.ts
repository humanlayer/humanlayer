import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { IconNode } from 'lucide'
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, Link, MessageSquare } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export interface DiffFileHeaderProps {
  fileId: string
  path: string
  changeType: 'modified' | 'added' | 'deleted' | 'renamed'
  additions: number
  deletions: number
  commentCount?: number
  generated?: boolean
  reviewed: boolean
  collapsed: boolean
  keyboardFocused?: boolean
  onReviewedChange: (reviewed: boolean) => void
  onCollapsedChange: (collapsed: boolean) => void
  onOpenInEditor?: () => void
  onCopyLink?: () => void
  /** Copies the file's path on the host, as "Open in editor" resolves it. */
  onCopyPath?: () => void
  onPointerAction?: () => void
}

// React reported a click twice: `onPointerAction()`, then the change. Here each click is one message, and the caller runs its pointer action in the update that handles it.
export interface DiffFileHeaderInput<Msg>
  extends Pick<
    DiffFileHeaderProps,
    | 'fileId'
    | 'path'
    | 'changeType'
    | 'additions'
    | 'deletions'
    | 'commentCount'
    | 'generated'
    | 'reviewed'
    | 'collapsed'
    | 'keyboardFocused'
  > {
  readonly onReviewedChange: (reviewed: boolean) => Msg
  readonly onCollapsedChange: (collapsed: boolean) => Msg
  readonly onOpenInEditor?: Msg | undefined
  readonly onCopyLink?: Msg | undefined
  readonly onCopyPath?: Msg | undefined
}

// `DiffFileHeader(h, { fileId, path, ..., onCollapsedChange: (collapsed) => Msg, onReviewedChange: (reviewed) => Msg, onOpenInEditor?: Msg })`.
// Each tooltip is a keyed child named after `fileId`, so every header in a list needs a distinct `fileId`.
export const DiffFileHeader = <Msg>(h: Html.H<Msg>, input: DiffFileHeaderInput<Msg>) => {
  const { fileId, path, changeType, additions, deletions, commentCount = 0, generated = false } = input
  const tooltipButton = (
    name: string,
    label: string,
    icon: { readonly name: string; readonly node: IconNode },
    message: Msg,
    content: View.Children<Msg>,
  ) =>
    Tooltip(h, {
      key: `${fileId}:${name}`,
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, { variant: 'ghost', size: 'icon', class: 'size-7 shrink-0 @max-[24rem]:hidden' })
            .attr('aria-label', label)
            .on('click', message),
        ).children(
          Icon(h, icon.name, icon.node, { class: 'size-3.5' }),
          TooltipContent(h, tooltip, { children: content }),
        ),
    })

  return h.div
    .attrs({
      'data-diff-file-id': fileId,
      'data-keyboard-focused': input.keyboardFocused ? 'true' : undefined,
    })
    .class(
      `@container relative flex min-h-10 w-full min-w-0 items-center gap-2 overflow-hidden border-b border-border/80 bg-muted/70 px-2 shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--border)_65%,transparent)] ${input.keyboardFocused ? 'z-10 border-b-[var(--terminal-accent)] bg-[color-mix(in_srgb,var(--terminal-accent)_18%,var(--muted))] shadow-[inset_4px_0_0_var(--terminal-accent),inset_0_0_0_1px_color-mix(in_srgb,var(--terminal-accent)_45%,transparent)]' : ''}`,
    )
    .children(
      Button(h, { variant: 'ghost', size: 'icon', class: 'size-7' })
        .attr('aria-label', input.collapsed ? `Expand ${path}` : `Collapse ${path}`)
        .on('click', input.onCollapsedChange(!input.collapsed))
        .children(
          input.collapsed
            ? Icon(h, 'ChevronRight', ChevronRight, { class: 'size-3.5' })
            : Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5' }),
        ),
      h.div
        .class('flex min-w-0 flex-1 items-center gap-1')
        .children(
          h.div.attr('title', path).class('min-w-0 truncate font-mono text-sm font-medium').children(path),
          input.onOpenInEditor !== undefined &&
            tooltipButton(
              'open-in-editor',
              `Open ${path} in editor`,
              { name: 'ExternalLink', node: ExternalLink },
              input.onOpenInEditor,
              ['Open in editor ', KeyboardShortcut(h).children('O')],
            ),
          input.onCopyLink !== undefined &&
            tooltipButton('copy-link', `Copy link to ${path}`, { name: 'Link', node: Link }, input.onCopyLink, [
              'Copy file link',
            ]),
          input.onCopyPath !== undefined &&
            tooltipButton('copy-path', `Copy path of ${path}`, { name: 'Copy', node: Copy }, input.onCopyPath, [
              'Copy file path',
            ]),
        ),
      commentCount > 0 &&
        h.span
          .attr('aria-label', `${commentCount} open ${commentCount === 1 ? 'comment' : 'comments'}`)
          .class('flex shrink-0 items-center gap-1 text-xs text-muted-foreground')
          .children(Icon(h, 'MessageSquare', MessageSquare, { class: 'size-3.5' }), String(commentCount)),
      h.span
        .class('shrink-0 text-xs uppercase text-muted-foreground @max-[20rem]:hidden')
        .children(changeType),
      h.span.class('shrink-0 text-xs text-[var(--terminal-success)]').children(`+${additions}`),
      h.span.class('shrink-0 text-xs text-destructive').children(`-${deletions}`),
      generated &&
        h.span
          .class('shrink-0 border border-border px-1 text-xs text-muted-foreground @max-[20rem]:hidden')
          .children('generated'),
      Button(h, { variant: input.reviewed ? 'secondary' : 'ghost', size: 'sm', class: 'shrink-0' })
        .attrs({ 'aria-label': 'Reviewed', 'aria-pressed': String(input.reviewed) })
        .on('click', input.onReviewedChange(!input.reviewed))
        .children(
          h.span.class('@max-[16rem]:hidden').children('Reviewed'),
          h.span
            .attr('aria-hidden', 'true')
            .class('flex size-4 items-center justify-center border border-current')
            .children(input.reviewed && Icon(h, 'Check', Check, { class: 'size-3' })),
        ),
    )
}

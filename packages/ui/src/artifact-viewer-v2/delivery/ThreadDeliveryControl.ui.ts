import type { Html } from '@effect/ui/html'
import { Check, ChevronDown, LoaderCircle, MessageSquareShare } from 'lucide'

import { Button } from '../../components/button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.ui'
import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from './types'

interface ThreadDeliveryControlBaseInput<Msg> {
  readonly key?: string | undefined
  readonly pending?: boolean | undefined
  readonly error?: string | null | undefined
  readonly class?: string | undefined
  readonly mode?: ArtifactDeliveryMode | undefined
  readonly onModeChange?: ((mode: ArtifactDeliveryMode) => Msg | undefined) | undefined
  /**
   * Keep the label on one line, and show only an icon when the nearest `@container`
   * ancestor is narrower than 15rem. The label stays the accessible name and tooltip.
   */
  readonly compact?: boolean | undefined
}

export type ThreadDeliveryControlInput<Msg> = ThreadDeliveryControlBaseInput<Msg> &
  (
    | {
        readonly capability: Extract<ArtifactDeliveryCapability, { kind: 'send' | 'queue' }>
        readonly onDeliver: (mode: ArtifactDeliveryMode) => Msg | undefined
        readonly onCopy?: undefined
      }
    | {
        readonly capability: Extract<ArtifactDeliveryCapability, { kind: 'copy' }>
        readonly onCopy: () => Msg | undefined
        readonly onDeliver?: undefined
      }
  )

const MODES = ['send', 'send-and-resolve'] as const

const isMode = (value: string): value is ArtifactDeliveryMode => value === 'send' || value === 'send-and-resolve'

const modeLabel = (mode: ArtifactDeliveryMode) => (mode === 'send' ? 'Send to Agent' : 'Send to Agent & Resolve')

const labelOf = (kind: ArtifactDeliveryCapability['kind'], mode: ArtifactDeliveryMode) => {
  if (kind === 'copy') {
    return 'Copy for Agent'
  }
  return modeLabel(mode)
}

/** Quiet per-thread action for one open root thread. Give `key` when more than one is drawn in a view. */
export const ThreadDeliveryControl = <Msg>(h: Html.H<Msg>, input: ThreadDeliveryControlInput<NoInfer<Msg>>) => {
  const { capability, onDeliver, onCopy, onModeChange, error } = input
  const pending = input.pending ?? false
  const mode = input.mode ?? 'send'
  const compact = input.compact ?? false
  const label = labelOf(capability.kind, mode)
  if (capability.kind === 'copy' ? !onCopy : !onDeliver) {
    return h.text('')
  }
  const runAction = () => (capability.kind === 'copy' ? onCopy?.() : onDeliver?.(mode))

  const actionButton = () =>
    h.button
      .attrs({
        type: 'button',
        'aria-label': compact ? label : undefined,
        title: compact ? label : undefined,
      })
      .disabled(pending)
      .class(cn('artifact-viewer-v2-comment-thread-action', compact && 'whitespace-nowrap'))
      .on('click', () => runAction())
      .children(
        pending
          ? Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-3 w-3 animate-spin' })
          : compact
            ? Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'hidden h-3 w-3 @max-[15rem]:block' })
            : null,
        compact ? h.span.class('@max-[15rem]:hidden').children(label) : label,
      )

  const row = capability.kind !== 'copy' && onModeChange
    ? DropdownMenu(h, {
        key: input.key,
        props: { items: MODES.map((item) => ({ value: item, label: modeLabel(item) })), align: 'end' },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => undefined,
          Picked: ({ value }) => (isMode(value) ? onModeChange(value) : undefined),
        },
        view: (menu) =>
          h.div
            .class('flex items-stretch')
            .children(
              actionButton(),
              DropdownMenuContent(h, menu, {
                children: MODES.map((item) =>
                  DropdownMenuItem(h, menu, {
                    value: item,
                    children: [
                      item === mode ? Icon(h, 'Check', Check, { class: 'size-3' }) : h.span.class('size-3'),
                      modeLabel(item),
                    ],
                  }),
                ),
              }),
              DropdownMenuTrigger(
                menu,
                Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-6' })
                  .attr('aria-label', 'Choose thread delivery mode')
                  .children(Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3' })),
              ),
            ),
      })
    : h.div.class('flex items-stretch').children(actionButton())

  return h.div
    .class(cn('space-y-1', input.class))
    .children(row, error ? h.p.attr('role', 'alert').class('text-xs text-destructive').children(error) : null)
}

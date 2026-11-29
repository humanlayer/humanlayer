import type { Html } from '@effect/ui/html'
import { Check, ChevronDown, Clipboard, LoaderCircle, MessageSquareShare } from 'lucide'

import { Button } from '../../components/button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  type DropdownMenuParts,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.ui'
import { KeyboardShortcut } from '../../components/keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/tooltip.ui'
import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import type { ArtifactDeliveryCapability, ArtifactDeliveryMode } from './types'

interface BulkDeliveryControlBaseInput<Msg> {
  readonly key?: string | undefined
  readonly mode: ArtifactDeliveryMode
  readonly count: number
  readonly pending?: boolean | undefined
  readonly error?: string | null | undefined
  readonly onResolveSentComments?: (() => Msg | undefined) | null | undefined
  readonly isNarrow?: boolean | undefined
  readonly menuOnly?: boolean | undefined
  readonly showShortcut?: boolean | undefined
  readonly primaryLabel?: string | undefined
  readonly class?: string | undefined
}

export type BulkDeliveryControlInput<Msg> = BulkDeliveryControlBaseInput<Msg> &
  (
    | {
        readonly capability: Extract<ArtifactDeliveryCapability, { kind: 'send' | 'queue' }>
        readonly onDeliver: (mode: ArtifactDeliveryMode) => Msg | undefined
        readonly onModeChange: (mode: ArtifactDeliveryMode) => Msg | undefined
        // With `menuOnly` a pick in the menu both sets the mode and delivers. An event carries one message, so this is that message;
        // without it a pick sends `onDeliver(mode)` alone.
        readonly onPickMode?: ((mode: ArtifactDeliveryMode) => Msg | undefined) | undefined
        readonly onCopy?: undefined
      }
    | {
        readonly capability: Extract<ArtifactDeliveryCapability, { kind: 'copy' }>
        readonly onCopy: () => Msg | undefined
        readonly onDeliver?: undefined
        readonly onModeChange?: undefined
        readonly onPickMode?: undefined
      }
  )

const MODES = ['send', 'send-and-resolve'] as const

const isMode = (value: string): value is ArtifactDeliveryMode => value === 'send' || value === 'send-and-resolve'

const modeLabel = (mode: ArtifactDeliveryMode) =>
  mode === 'send' ? 'Send all Comments to Agent' : 'Send all Comments to Agent & Resolve'

// The bulk "send comments" control: `BulkDeliveryControl(h, { capability, mode, count, onDeliver: (mode) => msg, onModeChange: (mode) => msg, ... })`.
// Give `key` when more than one is drawn in a view. Draws nothing with a count of 0.
export const BulkDeliveryControl = <Msg>(h: Html.H<Msg>, input: BulkDeliveryControlInput<NoInfer<Msg>>) => {
  const { capability, mode, count, error, onDeliver, onModeChange, onCopy, onResolveSentComments } = input
  const pending = input.pending ?? false
  const isNarrow = input.isNarrow ?? false
  const menuOnly = input.menuOnly ?? false
  const showShortcut = input.showShortcut ?? true
  if (count === 0) {
    return h.text('')
  }
  const disabled = pending || count === 0

  const errorLine = () =>
    error ? h.p.attr('role', 'alert').class('text-xs text-destructive').children(error) : null

  if (capability.kind === 'copy') {
    return h.div
      .class(cn('artifact-viewer-v2-bulk-delivery space-y-1', input.class))
      .children(
        Button(h, { size: 'sm', variant: 'outline', class: 'w-full justify-center' })
          .disabled(disabled)
          .on('click', () => onCopy?.())
          .children(Icon(h, 'Clipboard', Clipboard, { class: 'h-3.5 w-3.5' }), ` Copy for Agent (${count})`),
        errorLine(),
      )
  }
  if (!onDeliver || !onModeChange) {
    return h.text('')
  }

  const label = input.primaryLabel ?? (mode === 'send-and-resolve' ? 'Send + Resolve' : 'Send to Agent')
  const summary = `${label}: ${count} open ${count === 1 ? 'comment' : 'comments'}`
  const pick = (value: string) => {
    if (!isMode(value)) {
      return undefined
    }
    if (!menuOnly) {
      return onModeChange(value)
    }
    return input.onPickMode ? input.onPickMode(value) : onDeliver(value)
  }

  const modeMenu = (menu: DropdownMenuParts) =>
    DropdownMenuContent(h, menu, {
      class: 'min-w-[260px]',
      children: MODES.map((item) =>
        DropdownMenuItem(h, menu, {
          value: item,
          class: 'flex items-center justify-between focus:[&_svg]:!text-background',
          children: [
            h.div
              .class('flex items-center gap-2')
              .children(
                Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'h-3.5 w-3.5' }),
                h.span.children(modeLabel(item)),
              ),
            item === mode ? Icon(h, 'Check', Check, { class: 'h-3.5 w-3.5 text-muted-foreground' }) : null,
          ],
        }),
      ),
    })

  const menuProps = { items: MODES.map((item) => ({ value: item, label: modeLabel(item) })), align: 'end' } as const
  const menuEvents = {
    RequestedOpen: () => undefined,
    RequestedClose: () => undefined,
    Picked: ({ value }: { readonly value: string }) => pick(value),
  }

  if (menuOnly) {
    // The tooltip owns the outer closure: a closure only re-runs with the owner that declared it, and the trigger has to follow the menu's open state.
    return Tooltip(h, {
      key: input.key,
      props: {},
      view: (tooltip) =>
        DropdownMenu(h, {
          key: input.key,
          props: menuProps,
          onEmit: menuEvents,
          view: (menu) =>
            h.div
              .class(cn('artifact-viewer-v2-bulk-delivery', input.class))
              .children(
                modeMenu(menu),
                // `disabled` goes on after the trigger part, which sets the attribute itself.
                TooltipTrigger(
                  tooltip,
                  DropdownMenuTrigger(
                    menu,
                    Button(h, { variant: 'ghost', class: 'h-8 min-w-8 gap-1 px-2 text-xs' }).attr('aria-label', summary),
                  ).disabled(disabled),
                ).children(
                  pending
                    ? Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-3.5 w-3.5 animate-spin' })
                    : Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'h-3.5 w-3.5' }),
                  h.span.class('opacity-70').children(String(count)),
                  TooltipContent(h, tooltip, { children: [`${label} (${count})`] }),
                ),
              ),
        }),
    })
  }

  return h.div
    .class(cn('artifact-viewer-v2-bulk-delivery space-y-1', input.class))
    .children(
      DropdownMenu(h, {
        key: input.key,
        props: menuProps,
        onEmit: menuEvents,
        view: (menu) =>
          h.div
            .attrs({ role: 'group', 'aria-label': 'Send comments actions' })
            .class('flex items-stretch')
            .children(
              Button(h, { variant: 'default', class: 'h-auto min-w-0 flex-1 rounded-r-none px-2 py-0.5 text-xs' })
                .disabled(disabled)
                .on('click', () => onDeliver(mode))
                .attr('aria-label', summary)
                .children(
                  pending
                    ? Icon(h, 'LoaderCircle', LoaderCircle, { class: 'mr-1 h-3 w-3 animate-spin' })
                    : Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'mr-1 h-3 w-3' }),
                  isNarrow ? null : h.span.class('artifact-viewer-v2-bulk-delivery-label').children(label),
                  h.span
                    .class('artifact-viewer-v2-bulk-delivery-count opacity-70')
                    .children(isNarrow ? String(count) : `(${count})`),
                  showShortcut
                    ? KeyboardShortcut(h, { size: 'xs', class: 'artifact-viewer-v2-bulk-delivery-shortcut ml-1' }).children(
                        '⌥+C',
                      )
                    : null,
                ),
              modeMenu(menu),
              DropdownMenuTrigger(
                menu,
                Button(h, { variant: 'default', class: 'h-auto rounded-l-none border-l-0 px-1.5 py-0.5 text-xs' })
                  .attr('aria-label', 'Choose delivery mode')
                  .children(Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3.5 w-3.5' })),
              ).disabled(disabled),
            ),
      }),
      errorLine(),
      onResolveSentComments
        ? Button(h, { size: 'sm', variant: 'outline' })
            .disabled(pending)
            .on('click', () => onResolveSentComments())
            .children('Resolve Sent Comments')
        : null,
    )
}

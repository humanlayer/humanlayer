import { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './dialog.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'

export type ShortcutKeys =
  | { readonly combination: readonly string[] }
  | { readonly alternatives: readonly (readonly string[])[] }
  | { readonly sequence: readonly string[] }

export type ShortcutDisplay = {
  readonly mac: ShortcutKeys
  readonly nonMac: ShortcutKeys
}

export type HotkeyHelpGroup = {
  label: string
  scope?: string
  shortcuts: readonly {
    label: string
    display: ShortcutDisplay
  }[]
}

export const KEYCAP_SIZES = {
  sm: 'min-w-6 px-1.5 py-1 text-[10px]!',
  md: 'min-w-7 px-2 py-1.5 text-xs!',
} as const

// Draw the label with the caller's chain: `Keycap(h, { size: 'md' }).children('R')`.
export const Keycap = <Msg>(
  h: Html.H<Msg>,
  input?: { readonly size?: keyof typeof KEYCAP_SIZES | undefined; readonly class?: string | undefined },
) =>
  KeyboardShortcut(h, {
    size: 'xs',
    class: cn('h-auto justify-center rounded-none', KEYCAP_SIZES[input?.size ?? 'sm'], input?.class),
  })

const shortcutKeycaps = <Msg>(h: Html.H<Msg>, keys: ShortcutKeys) => {
  if ('sequence' in keys) {
    return [Keycap(h).children(keys.sequence.join(','))]
  }
  const combinations = 'combination' in keys ? [keys.combination] : keys.alternatives
  return combinations.flatMap((combination, index) => [
    index > 0 ? h.span.key(`or-${index}`).class('px-0.5 text-[9px] text-muted-foreground').children('or') : undefined,
    ...combination.map((key, keyIndex) => Keycap(h).key(`${index}-${key}-${keyIndex}`).children(key)),
  ])
}

// Radix's `<Dialog open onOpenChange>`: `onOpenChange` maps the request to your message. `closeOnEscape: false` is what `onEscapeKeyDown`'s `event.preventDefault()` did. `children` is the slot above the reference list. Give it a `key` when drawn twice in one view.
export const HotkeyHelpModal = <Msg, C extends View.Children<Msg> = readonly []>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly open: boolean
    readonly onOpenChange: (open: boolean) => NoInfer<Msg> | undefined
    readonly groups: readonly HotkeyHelpGroup[]
    readonly platform: 'mac' | 'nonMac'
    readonly closeOnEscape?: boolean | undefined
    readonly children?: C | undefined
  },
) =>
  Dialog(h, {
    key: input.key,
    props: { open: input.open },
    onEmit: {
      RequestedOpen: () => input.onOpenChange(true),
      RequestedClose: ({ reason }) =>
        reason === 'escape-key' && input.closeOnEscape === false ? undefined : input.onOpenChange(false),
    },
    view: (dialog) =>
      DialogContent(h, dialog, {
        overlayClass: 'z-[60]',
        class:
          'z-[60] grid max-h-[85vh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-none p-0 sm:max-w-[1200px]',
        children: [
          DialogHeader(h, { class: 'gap-1 border-b px-4 py-3 pr-12 text-left' }).children(
            DialogTitle(h, dialog, { class: 'text-[15px]' }).children('Hotkeys Guide'),
            DialogDescription(h, dialog, { class: 'sr-only' }).children(
              'A complete keyboard shortcut reference grouped by where shortcuts work.',
            ),
          ),
          h.div
            .class('overflow-y-auto p-4')
            .children(
              input.children,
              input.children !== undefined &&
                h.div
                  .class('flex items-baseline gap-2 px-2 pb-1.5 text-[11px] font-medium text-muted-foreground')
                  .children(h.h2.children('Full reference')),
              h.div.class('columns-1 gap-7 md:columns-2').children(
                input.groups.map((group) =>
                  h.section
                    .key(group.label)
                    .class('mb-5 break-inside-avoid')
                    .children(
                      h.div
                        .class('flex items-baseline gap-2 px-2 pb-1.5 text-[11px] font-medium text-muted-foreground')
                        .children(
                          h.h2.children(group.label),
                          group.scope ? h.span.class('text-[9px] opacity-70').children(group.scope) : undefined,
                        ),
                      h.div
                        .class('border-t')
                        .children(
                          group.shortcuts.map((shortcut) =>
                            h.div
                              .key(shortcut.label)
                              .class(
                                'grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b px-2 py-1.5 text-xs',
                              )
                              .children(
                                h.span.children(shortcut.label),
                                h.span
                                  .class('flex items-center justify-end gap-1')
                                  .children(shortcutKeycaps(h, shortcut.display[input.platform])),
                              ),
                          ),
                        ),
                    ),
                ),
              ),
            ),
          h.div
            .class('flex min-h-10 items-center justify-between border-t bg-muted/30 px-4 py-2 text-[10px] text-muted-foreground')
            .children(
              h.span.children('Reference only'),
              h.span.class('flex items-center gap-1.5').children(Keycap(h).children('Esc'), h.span.children('close')),
            ),
        ],
      }) ?? View.text(''),
  })

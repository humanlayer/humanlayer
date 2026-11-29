import type { Html } from '@effect/ui/html'
import { ExternalLink } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { Button } from './button.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { Tooltip, TooltipContent } from './tooltip.ui'

// `OpenableFilename(h, { path, displayPath, onOpen: (path) => msg, shortcutKey, class })`. Give it a `key` when a view draws several.
// The click's `stopPropagation()` is not reproduced (the kit's handlers cannot stop it); the tooltip's popup is the last child of the button.
export const OpenableFilename = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly path: string
    readonly displayPath?: string | undefined
    readonly onOpen?: ((path: string) => NoInfer<Msg>) | undefined
    readonly shortcutKey?: string | undefined
    readonly class?: string | undefined
  },
) => {
  const { path, displayPath, onOpen, shortcutKey = 'O', class: className = 'text-sm' } = input
  return h.span
    .class('inline-flex items-center gap-1')
    .children(
      h.code.class(`font-mono text-muted-foreground ${className}`).children(displayPath || path),
      onOpen &&
        Tooltip(h, {
          key: input.key,
          props: { delayDuration: 400, side: 'bottom' },
          view: (tooltip) =>
            // The Radix trigger carries only `data-state`, with no `data-slot`.
            tooltip
              .trigger(
                Button(h, { variant: 'ghost', size: 'icon', class: 'w-5 h-5 hover:bg-accent/10' }).on('click', () =>
                  onOpen(path),
                ),
              )
              .attr('data-state', tooltip.open ? 'delayed-open' : 'closed')
              .children(
                Icon(h, 'ExternalLink', ExternalLink, { class: 'w-3 h-3' }),
                TooltipContent(h, tooltip, {
                  children: [
                    h.p
                      .class('flex items-center gap-1')
                      .children('Open in editor ', KeyboardShortcut(h).children(shortcutKey)),
                  ],
                }),
              ),
        }),
    )
}

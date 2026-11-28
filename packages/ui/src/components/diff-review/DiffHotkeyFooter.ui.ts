import type { Html } from '@effect/ui/html'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Maximize2,
  MessageSquare,
  Minimize2,
  MousePointerClick,
  type IconNode,
} from 'lucide'

import { Icon } from '../../effect-ui/icon'

// The name is the lucide-react class suffix: lucide-react writes `lucide-maximize-2`, so the digit takes a dash.
type HotkeyHint = { readonly key: string; readonly name: string; readonly node: IconNode }

const BASE_HINTS: readonly HotkeyHint[] = [
  { key: 'j', name: 'ArrowDown', node: ArrowDown },
  { key: 'k', name: 'ArrowUp', node: ArrowUp },
  { key: 'h', name: 'ChevronRight', node: ChevronRight },
  { key: 'l', name: 'ChevronDown', node: ChevronDown },
  { key: 'c', name: 'MessageSquare', node: MessageSquare },
  { key: 'v', name: 'Check', node: Check },
  { key: 'o', name: 'ExternalLink', node: ExternalLink },
]

const KBD_CLASS =
  'min-w-3 bg-[color-mix(in_srgb,var(--terminal-fg)_12%,transparent)] px-[3px] text-center font-mono text-[10px] font-semibold text-[var(--terminal-fg)]'

// Static reminder of the commands available at the keyboard-owned diff target.
export const DiffHotkeyFooter = <Msg>(
  h: Html.H<Msg>,
  input: { readonly canExtendRange: boolean; readonly isFullscreen: boolean },
) => {
  const hints: readonly HotkeyHint[] = [
    ...BASE_HINTS,
    input.isFullscreen
      ? { key: 'f', name: 'Minimize-2', node: Minimize2 }
      : { key: 'f', name: 'Maximize-2', node: Maximize2 },
  ]

  return h.div
    .attrs({ 'data-diff-hotkey-footer': '', 'aria-hidden': 'true' })
    .class(
      'flex shrink-0 select-none items-center gap-2.5 overflow-hidden border-t border-border bg-[color-mix(in_srgb,var(--terminal-bg)_82%,transparent)] px-2 py-1 text-[var(--terminal-fg-dim)]',
    )
    .children(
      hints.map((hint, index) =>
        h.div
          .key(hint.key)
          .class('contents')
          .children(
            h.div
              .class('inline-flex items-center gap-1 leading-none')
              .children(h.kbd.class(KBD_CLASS).children(hint.key), Icon(h, hint.name, hint.node, { class: 'size-3' })),
            index === 1 && input.canExtendRange
              ? h.div
                  .class('inline-flex items-center gap-1 leading-none')
                  .attrs({ title: 'Shift-click or Shift-J/K extends the selected line range' })
                  .children(
                    h.kbd.class(KBD_CLASS).children('⇧'),
                    Icon(h, 'MousePointerClick', MousePointerClick, { class: 'size-3' }),
                  )
              : null,
          ),
      ),
    )
}

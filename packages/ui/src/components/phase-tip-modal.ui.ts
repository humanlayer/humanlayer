import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './dialog.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { PhaseTipContent, PhaseTipRoot } from './phase-tip-banner.ui'
import { SessionLabelBadge } from './session-label-badge.ui'

const TABS = ['Artifacts', 'Minimap', 'Tips', 'Summary']

// `PhaseTipModal(h, { open, phase, onOpenChange, onClose, onDontShowPhase, onNeverShowTips, class? })` returns the nodes to spread into the caller's `.children(...)`:
// the dialog, or none when the phase has no tip. Each callback is the message to send; `onOpenChange` gets `false`, the only value a dialog with no trigger sends.
// A press outside does not close it, as React's `onPointerDownOutside` preventDefault made it. Leave the React file in place: a dialog with no trigger is not an Island.
export const PhaseTipModal = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly open: boolean
    readonly phase: string
    readonly onOpenChange: (open: boolean) => NoInfer<Msg> | undefined
    readonly onClose: NoInfer<Msg>
    readonly onDontShowPhase: NoInfer<Msg>
    readonly onNeverShowTips: NoInfer<Msg>
    readonly class?: string | undefined
  },
) =>
  PhaseTipRoot(input.phase, [
    Dialog(h, {
      key: 'phase-tip-modal',
      props: { open: input.open, finalFocus: false },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: ({ reason }) => (reason === 'outside-press' ? undefined : input.onOpenChange(false)),
      },
      view: (dialog) =>
        DialogContent(h, dialog, {
          class: cn('sm:max-w-2xl text-sm', input.class),
          children: [
            DialogHeader(h).children(
              DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-sm font-medium' }).children(
                'Workflow Phase:',
                SessionLabelBadge(h, {
                  label: { name: `rpi:${input.phase}`, title: input.phase },
                  class: 'w-auto text-xs',
                }),
              ),
            ),
            h.div.class('max-h-[60vh] overflow-y-auto').children(PhaseTipContent(h, { phase: input.phase })),
            h.div
              .class('flex justify-center mb-2')
              .children(
                h.div
                  .class('flex flex-col items-center gap-1 border border-dashed border-border rounded-md p-3 w-fit')
                  .children(
                    h.div
                      .class(
                        'bg-muted text-muted-foreground inline-flex h-8 w-fit items-center justify-center rounded-lg p-[3px]',
                      )
                      .children(
                        TABS.map((tab) =>
                          h.span
                            .key(tab)
                            .class(
                              cn(
                                'uppercase tracking-wider inline-flex h-[calc(100%-1px)] items-center justify-center rounded-md px-1.5 text-xs font-medium',
                                tab === 'Tips'
                                  ? 'bg-background text-foreground shadow-sm'
                                  : 'border border-transparent text-muted-foreground',
                              ),
                            )
                            .children(tab),
                        ),
                      ),
                    h.p.class('text-xs text-muted-foreground').children('You can view these tips in the right sidebar'),
                  ),
              ),
            DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
              Button(h, { variant: 'secondary', size: 'sm' })
                .on('click', input.onDontShowPhase)
                .children("Don't show this tip again"),
              Button(h, { variant: 'secondary', size: 'sm' }).on('click', input.onNeverShowTips).children('Never show tips'),
              Button(h, { variant: 'default', size: 'sm' })
                .on('click', input.onClose)
                .children(
                  'Got it',
                  KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
                    typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘+Enter' : 'Ctrl+Enter',
                  ),
                ),
            ),
          ],
        }) ?? h.text(''),
    }),
  ])

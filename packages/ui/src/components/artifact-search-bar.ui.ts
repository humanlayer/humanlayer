import { Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect, Stream } from 'effect'
import { ChevronDown, ChevronUp, Search, X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from './input-group.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.ui'

// The input's key handling. Enter is a no-op (no submit, no navigate, no close). Escape is heard in the capture phase and only while this input has focus, so with the input blurred it passes through to the surrounding panel (close fullscreen, navigate back, ...); it presses the close button, so whatever the `close` part does happens, and stops the key there.
const HandleSearchInputKeys = Mount.makeStream('HandleSearchInputKeys', {}, (node: HTMLInputElement) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      const ownerDocument = node.ownerDocument
      const onEnter = (event: KeyboardEvent) => {
        if (event.key === 'Enter') {
          event.preventDefault()
        }
      }
      const onEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && node === ownerDocument.activeElement) {
          event.stopImmediatePropagation()
          event.preventDefault()
          node
            .closest('[data-slot="input-group"]')
            ?.querySelector<HTMLButtonElement>('button[aria-label="Close search"]')
            ?.click()
        }
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          node.addEventListener('keydown', onEnter)
          ownerDocument.addEventListener('keydown', onEscape, { capture: true })
        }),
        () =>
          Effect.sync(() => {
            node.removeEventListener('keydown', onEnter)
            ownerDocument.removeEventListener('keydown', onEscape, { capture: true })
          }),
      )
    }),
  ),
)

const isMacPlatform = () => typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')

// `ArtifactSearchBar(h, { query, totalMatches, currentIndex, parts: artifactSearch })` with the hook port's parts (`UiArtifactSearch`): its `queryInput` carries the value, the input handler and the ref, and `previous`, `next` and `close` the clicks.
// Each Tooltip is a child of the caller, so give `key` when two bars are drawn in one view; the three tooltips are keyed under it.
export const ArtifactSearchBar = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly query: string
    readonly totalMatches: number
    readonly currentIndex: number
    readonly parts: {
      readonly queryInput: View.Part<'input', []>
      readonly previous: View.Part<'button', []>
      readonly next: View.Part<'button', []>
      readonly close: View.Part<'button', []>
    }
  },
) => {
  const { query, totalMatches, currentIndex, parts } = input
  const prefix = input.key ?? 'artifact-search-bar'
  const navDisabled = totalMatches < 2
  const showCounter = query.length > 0
  const isMac = isMacPlatform()

  return InputGroup(h, { class: 'h-8 w-72 max-w-full shadow-sm bg-background' }).children(
    InputGroupAddon(h, { align: 'inline-start', class: 'shrink-0' }).children(
      Icon(h, 'Search', Search, { class: 'size-4 opacity-50' }),
    ),
    parts
      .queryInput(
        InputGroupInput(h, { class: 'min-w-0' }).attrs({
          placeholder: 'Search in artifact…',
          'aria-label': 'Search in artifact',
        }),
      )
      .onMount(HandleSearchInputKeys()),
    showCounter
      ? InputGroupAddon(h, { align: 'inline-end', class: 'shrink-0 gap-1' }).children(
          InputGroupText(h, { class: 'text-xs tabular-nums' }).children(
            totalMatches === 0 ? 'No matches' : `${currentIndex + 1}/${totalMatches}`,
          ),
          h.span.attrs({ 'aria-hidden': 'true' }).class('ml-1 h-4 w-px bg-border'),
          Tooltip(h, {
            key: `${prefix}:previous`,
            props: {},
            view: (tooltip) =>
              TooltipTrigger(
                tooltip,
                parts
                  .previous(InputGroupButton(h, { size: 'icon-xs' }))
                  .disabled(navDisabled)
                  .attrs({ 'aria-label': 'Previous match' }),
              ).children(
                Icon(h, 'ChevronUp', ChevronUp, { class: 'size-3.5' }),
                TooltipContent(h, tooltip, {
                  children: [
                    h.p
                      .class('flex items-center gap-1')
                      .children('Previous ', KeyboardShortcut(h).children(isMac ? '⇧+⌘+g' : 'Shift+Ctrl+g')),
                  ],
                }),
              ),
          }),
          Tooltip(h, {
            key: `${prefix}:next`,
            props: {},
            view: (tooltip) =>
              TooltipTrigger(
                tooltip,
                parts
                  .next(InputGroupButton(h, { size: 'icon-xs' }))
                  .disabled(navDisabled)
                  .attrs({ 'aria-label': 'Next match' }),
              ).children(
                Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5' }),
                TooltipContent(h, tooltip, {
                  children: [
                    h.p
                      .class('flex items-center gap-1')
                      .children('Next ', KeyboardShortcut(h).children(isMac ? '⌘+g' : 'Ctrl+g')),
                  ],
                }),
              ),
          }),
        )
      : null,
    InputGroupAddon(h, { align: 'inline-end', class: 'shrink-0' }).children(
      Tooltip(h, {
        key: `${prefix}:close`,
        props: {},
        view: (tooltip) =>
          TooltipTrigger(
            tooltip,
            parts.close(InputGroupButton(h, { size: 'icon-xs' })).attrs({ 'aria-label': 'Close search' }),
          ).children(
            Icon(h, 'X', X, { class: 'size-3.5' }),
            TooltipContent(h, tooltip, {
              children: [
                h.p.class('flex items-center gap-1').children('Close search ', KeyboardShortcut(h).children('Esc')),
              ],
            }),
          ),
      }),
    ),
  )
}

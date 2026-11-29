import { Command as UiCommand, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Clock } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { fuzzySearch, highlightMatches } from '../lib/fuzzy-search'
import { cn } from '../lib/utils'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandRoot } from './command.ui'
import { Input } from './input.ui'
import { Popover, PopoverAnchor, PopoverContent } from './popover.ui'

const DirectoryInput = Html.ref('DirectorySearchInput.input', 'input')

// Radix left focus in the input when the popup opened (`onOpenAutoFocus` was prevented); the top-layer `<dialog>` takes it.
// The document hears the move first, in the capture phase, and hides it from the input's blur handler (which would close the popup); two frames on, once the kit has settled its own focus hand-off, focus goes back.
// `focusFirst` also focuses the input as the mount starts (React's `ref` callback did `el.focus()`), for an input that appears when editing starts.
export const holdFocusInInput = (node: HTMLInputElement, focusFirst = false): Stream.Stream<never> =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      if (focusFirst) {
        node.focus()
      }
      const ownerDocument = node.ownerDocument
      const onLeave = (event: FocusEvent) => {
        const next = event.relatedTarget
        if (event.target !== node || !(next instanceof HTMLDialogElement) || !next.hasAttribute('popover')) {
          return
        }
        event.stopImmediatePropagation()
        if (event.type === 'focusout') {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (ownerDocument.activeElement === next) {
                node.focus({ preventScroll: true })
              }
            }),
          )
        }
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          ownerDocument.addEventListener('blur', onLeave, { capture: true })
          ownerDocument.addEventListener('focusout', onLeave, { capture: true })
        }),
        () =>
          Effect.sync(() => {
            ownerDocument.removeEventListener('blur', onLeave, { capture: true })
            ownerDocument.removeEventListener('focusout', onLeave, { capture: true })
          }),
      )
    }),
  )

const KeepFocusInInput = Mount.makeStream('KeepFocusInInput', {}, (node: HTMLInputElement) => holdFocusInInput(node))

const RECENT_LIMIT = 10
// How long the dropdown stays after the input loses focus, so a press on an item still lands.
const CLOSE_DELAY = '200 millis'
const HANDLED_KEYS = ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']

const silent = () => Component.noop

const RecentDirectory = Schema.Struct({
  path: Schema.String,
  // The indices of the fuzzy match in `path`, left out when the entry is not a search result.
  indices: Schema.optional(Schema.Array(Schema.Number)),
})
type RecentDirectory = typeof RecentDirectory.Type

export const DirectorySearchInputProps = Schema.Struct({
  value: Schema.optional(Schema.String),
  placeholder: Schema.optional(Schema.String),
  recentDirectories: Schema.optional(Schema.Array(Schema.String)),
  class: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  // The DOM id the popup is anchored to: give each instance on a page its own.
  anchorId: Schema.optional(Schema.String),
})

export const DirectorySearchInputEvents = UiSchema.TaggedEnum({
  // The React `onChange(value)`: what the user typed, or the directory they picked.
  RequestedValue: { value: Schema.String },
})

const DirectorySearchInputMessage = UiSchema.TaggedEnum({
  UpdatedInput: { value: Schema.String },
  FocusedInput: {},
  BlurredInput: {},
  PressedKey: { key: Schema.String },
  PickedDirectory: { value: Schema.String },
  CompletedWaitBeforeClose: {},
  ChangedValueProp: { value: Schema.String },
})

const WaitBeforeClose = UiCommand.make('ui/WaitBeforeClose', {}, () =>
  Effect.sleep(CLOSE_DELAY).pipe(Effect.as(DirectorySearchInputMessage.CompletedWaitBeforeClose())),
)

const recentPreviewOf = (recentDirectories: ReadonlyArray<string>, search: string): ReadonlyArray<RecentDirectory> => {
  if (recentDirectories.length === 0) {
    return []
  }
  if (search === '') {
    return recentDirectories.slice(0, RECENT_LIMIT).map((path) => ({ path }))
  }
  return fuzzySearch(
    recentDirectories.map((path) => ({ path })),
    search,
    { keys: ['path'], threshold: 0.3, includeMatches: true },
  ).map((result) => {
    const path: string = result.item.path
    return { path, indices: result.matches?.find((match) => match.key === 'path')?.indices }
  })
}

// Draw it as `DirectorySearchInput(h, { props: { value, placeholder?, recentDirectories?, class?, disabled?, anchorId? }, onEmit: { RequestedValue: ({ value }) => msg } })`.
// The popup is anchored to the input by `anchorId`, so two inputs on one page need different ids.
export const DirectorySearchInput = Html.component({
  name: 'DirectorySearchInput',
  props: DirectorySearchInputProps,
  model: Schema.Struct({
    dropdownOpen: Schema.Boolean,
    isFocused: Schema.Boolean,
    recentPreview: Schema.Array(RecentDirectory),
    selectedIndex: Schema.Number,
    // What the user typed, until the `value` prop catches up: a render before the parent answers would write the old value over the typed text.
    pending: Schema.NullOr(Schema.String),
  }),
  message: DirectorySearchInputMessage,
  events: DirectorySearchInputEvents,
}).make({
  init: () => ({ dropdownOpen: false, isFocused: false, recentPreview: [], selectedIndex: 0, pending: null }),
  update: {
    UpdatedInput: ($, { value }) => {
      const recentDirectories = $.props.recentDirectories ?? []
      return $.evolve({
        dropdownOpen: value.length > 0 || recentDirectories.length > 0,
        selectedIndex: 0,
        pending: value,
        recentPreview: recentPreviewOf(recentDirectories, value),
      }).emit(DirectorySearchInputEvents.RequestedValue({ value }))
    },
    FocusedInput: ($) => {
      const recentDirectories = $.props.recentDirectories ?? []
      return recentDirectories.length > 0
        ? $.evolve({
            isFocused: true,
            dropdownOpen: true,
            recentPreview: recentPreviewOf(recentDirectories, ''),
          })
        : $.evolve({ isFocused: true })
    },
    BlurredInput: ($) => $.evolve({ isFocused: false }).run(WaitBeforeClose.make()),
    CompletedWaitBeforeClose: ($) => $.evolve({ dropdownOpen: false }),
    ChangedValueProp: ($, { value }) => ($.model.pending === value ? $.evolve({ pending: null }) : $.model),
    PressedKey: ($, { key }) => {
      const total = $.model.recentPreview.length
      if (key === 'ArrowDown') {
        return total > 0 ? $.evolve({ selectedIndex: (index) => (index + 1) % total }) : $.model
      }
      if (key === 'ArrowUp') {
        return total > 0 ? $.evolve({ selectedIndex: (index) => (index - 1 + total) % total }) : $.model
      }
      if (key === 'Enter') {
        const selected = $.model.dropdownOpen && total > 0 ? $.model.recentPreview[$.model.selectedIndex] : undefined
        return selected === undefined
          ? $.model
          : $.evolve({ dropdownOpen: false, pending: null })
              .emit(DirectorySearchInputEvents.RequestedValue({ value: selected.path }))
              .run(HtmlCommand.focus(DirectoryInput, silent))
      }
      return key === 'Escape' ? $.evolve({ dropdownOpen: false }).run(HtmlCommand.blur(DirectoryInput, silent)) : $.model
    },
    PickedDirectory: ($, { value }) =>
      $.evolve({ dropdownOpen: false, pending: null })
        .emit(DirectorySearchInputEvents.RequestedValue({ value }))
        .run(HtmlCommand.focus(DirectoryInput, silent)),
  },
  subscriptions: ({ props }) => [
    Subscription.make('DirectorySearchInput.value', [props.value ?? ''], ([value]) =>
      Stream.make(DirectorySearchInputMessage.ChangedValueProp({ value })),
    ),
  ],
  view: (h, model) => {
    const { value = '', placeholder = 'Select a directory to work in...', disabled = false } = h.props
    const shownValue = model.pending ?? value
    const anchorId = h.props.anchorId ?? 'directory-search-anchor'
    const open = model.dropdownOpen && model.isFocused && model.recentPreview.length > 0

    return Popover(h, {
      props: {
        open,
        modal: false,
        side: 'bottom',
        align: 'start',
        sideOffset: 4,
        avoidCollisions: false,
        initialFocus: false,
        anchor: anchorId,
      },
      onEmit: { ChangedOpen: () => undefined },
      view: (popover) =>
        h.div.class('relative').children(
          PopoverContent(h, popover, {
            class: 'w-[var(--anchor-width)] p-0',
            children: [
              Command(h, {
                props: { items: model.recentPreview.map((item) => ({ value: item.path, group: 'recent' })) },
                onEmit: {
                  Typed: () => undefined,
                  Picked: ({ value: path }) => DirectorySearchInputMessage.PickedDirectory({ value: path }),
                  Highlighted: () => undefined,
                },
                view: (command) =>
                  CommandRoot(h, command).children(
                    CommandList(h, command, {
                      children: [
                        model.recentPreview.length === 0
                          ? CommandEmpty(h, command, {
                              class: 'py-2 text-sm text-muted-foreground',
                              children: ['No recent directories'],
                            })
                          : null,
                        model.recentPreview.length > 0
                          ? CommandGroup(h, {
                              group: 'recent',
                              heading: 'Recent Directories',
                              children: model.recentPreview.map((item, idx) => {
                                const highlighted =
                                  item.indices === undefined ? null : highlightMatches(item.path, [...item.indices])
                                return CommandItem(h, command, {
                                  value: item.path,
                                  class: cn(
                                    'cursor-pointer',
                                    model.selectedIndex === idx && '!bg-accent/20',
                                    'data-[selected=true]:!bg-accent/20',
                                    '[&[data-selected=true]]:text-foreground',
                                  ),
                                  children: [
                                    h.div.class('flex items-center space-x-2 w-full').children(
                                      Icon(h, 'Clock', Clock, { class: 'w-4 h-4 flex-shrink-0' }),
                                      h.span
                                        .class('flex-1 truncate font-mono text-sm')
                                        .children(
                                          highlighted === null
                                            ? item.path
                                            : highlighted.map((segment, i) =>
                                                h.span
                                                  .key(String(i))
                                                  .class(cn(segment.highlighted && 'bg-accent/40 font-medium'))
                                                  .children(segment.text),
                                              ),
                                        ),
                                    ),
                                  ],
                                }).key(`recent-${idx}`)
                              }),
                            })
                          : null,
                      ],
                    }),
                  ),
              }),
            ],
          }),
          // Keyed so that the popup appearing before it does not make the input a new element, which would drop its focus.
          PopoverAnchor(h.div, anchorId).key('anchor').children(
            Input(h, { class: cn('font-mono', h.props.class) })
              .ref(DirectoryInput)
              .onMount(KeepFocusInInput())
              .value(shownValue)
              .attr('placeholder', placeholder)
              .disabled(disabled)
              .on('input', ({ value: typed }) => DirectorySearchInputMessage.UpdatedInput({ value: typed }))
              .on('focus', DirectorySearchInputMessage.FocusedInput())
              .on('blur', DirectorySearchInputMessage.BlurredInput())
              .on(
                'keydown',
                ({ key }) => (HANDLED_KEYS.includes(key) ? DirectorySearchInputMessage.PressedKey({ key }) : undefined),
                { preventDefault: true },
              ),
          ),
        ),
    })
  },
})

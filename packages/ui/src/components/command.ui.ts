import type { View } from '@effect/ui'
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Autocomplete as KitAutocomplete } from '@effect/ui-kit/Autocomplete'
import { defaultFilter } from 'cmdk'
import { Effect, Schema, Stream } from 'effect'
import { Search } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogProps, DialogTitle } from './dialog.ui'

// cmdk reads its items from the markup; the kit cannot, so the consumer lists them as data, in draw order.
// `value` is what cmdk took from `value` or from the item's text: it is what the filter scores, what `Picked` reports and what `data-value` shows. `group` ties an item to the `CommandGroup` that draws it.
export const CommandItemData = Schema.Struct({
  value: Schema.String,
  keywords: Schema.optional(Schema.Array(Schema.String)),
  disabled: Schema.optional(Schema.Boolean),
  group: Schema.optional(Schema.String),
})
export type CommandItemData = typeof CommandItemData.Type

export const CommandProps = Schema.Struct({
  items: Schema.Array(CommandItemData),
  // The input's text. cmdk's `search` is internal unless `CommandInput` is given a `value`: when this is defined it wins and the owner only emits `Typed`.
  search: Schema.optional(Schema.String),
  // cmdk's `shouldFilter` (true when left out): false draws every item in the given order.
  shouldFilter: Schema.optional(Schema.Boolean),
  loop: Schema.optional(Schema.Boolean),
  // The id of the input, which the sr-only label points at. The kit makes one when left out.
  id: Schema.optional(Schema.String),
  label: Schema.optional(Schema.String),
})

export const CommandEvents = UiSchema.TaggedEnum({
  // cmdk's `CommandInput` `onValueChange`: the new text.
  Typed: { search: Schema.String },
  // cmdk's `CommandItem` `onSelect`: a click or Enter on the item.
  Picked: { value: Schema.String },
  // cmdk's `Command` `onValueChange`: the item the highlight moved to.
  Highlighted: { value: Schema.NullOr(Schema.String) },
})

const CommandMessage = UiSchema.TaggedEnum({
  UpdatedCommandSearch: { search: Schema.String },
  PickedCommandItem: { value: Schema.String },
  HighlightedCommandItem: { value: Schema.NullOr(Schema.String) },
})

export interface CommandSegment {
  // `null` for the items that sit directly in the list.
  readonly group: string | null
  readonly items: ReadonlyArray<CommandItemData>
}

interface Scored {
  readonly item: CommandItemData
  readonly score: number
}

const byScoreDescending = (a: Scored, b: Scored) => b.score - a.score

// What cmdk's DOM sorting did: with a search, the items outside groups come first, then the groups, each by its best score, and the items of a group by score. Without one, the markup order.
export const commandLayout = (
  items: ReadonlyArray<CommandItemData>,
  search: string,
  shouldFilter: boolean,
): ReadonlyArray<CommandSegment> => {
  if (search === '' || !shouldFilter) {
    const segments: Array<CommandSegment> = []
    let run: { group: string | null; items: Array<CommandItemData> } | undefined
    for (const item of items) {
      const group = item.group ?? null
      if (run !== undefined && run.group === group) {
        run.items.push(item)
      } else {
        run = { group, items: [item] }
        segments.push(run)
      }
    }
    return segments
  }
  const scored = items
    .map((item): Scored => ({ item, score: defaultFilter(item.value, search, item.keywords === undefined ? [] : [...item.keywords]) }))
    .filter(({ score }) => score > 0)
  const loose = scored.filter(({ item }) => item.group === undefined).sort(byScoreDescending)
  const groups = new Map<string, Array<Scored>>()
  for (const entry of scored) {
    const group = entry.item.group
    if (group !== undefined) {
      groups.set(group, [...(groups.get(group) ?? []), entry])
    }
  }
  const grouped = [...groups.entries()]
    .map(([group, entries]) => ({ group, entries: [...entries].sort(byScoreDescending) }))
    .sort((a, b) => (b.entries[0]?.score ?? 0) - (a.entries[0]?.score ?? 0))
  return [
    ...(loose.length === 0 ? [] : [{ group: null, items: loose.map(({ item }) => item) }]),
    ...grouped.map(({ group, entries }) => ({ group, items: entries.map(({ item }) => item) })),
  ]
}

// cmdk highlights the first item that is not disabled; the kit highlights the first one. When that one is disabled, the first enabled item announces itself to the kit as hovered, as `select.ui.ts` does.
const HighlightFirstEnabledItem = Mount.make(
  'HighlightFirstEnabledItem',
  { args: { active: Schema.Boolean } },
  (node: HTMLElement, args, changes) => {
    const apply = ({ active }: { readonly active: boolean }) =>
      Effect.sync(() => {
        if (active) {
          node.dispatchEvent(new MouseEvent('mouseenter'))
        }
      })
    return apply(args).pipe(Effect.andThen(Stream.runForEach(changes, apply)), Effect.as(Component.noop))
  },
)

// Radix's focus scope selects the text of an input it focuses on open, so a prefilled search opens selected; the kit's dialog focuses the input with a plain caret. The mount sits on the dialog's header and runs once the dialog is drawn.
const SelectFocusedSearch = Mount.make('SelectFocusedSearch', {}, (node: HTMLElement) =>
  Effect.sleep('50 millis').pipe(
    Effect.andThen(
      Effect.sync(() => {
        const active = node.ownerDocument.activeElement
        if (active instanceof HTMLInputElement && node.closest('dialog')?.contains(active)) {
          active.select()
        }
        return Component.noop
      }),
    ),
  ),
)

const CommandModel = Schema.Struct({ search: Schema.String })

// cmdk's `Command` on the kit's inline `Autocomplete` (the list is always drawn and the arrow keys move through it). Its search is the owner's unless the `search` prop is given. Scoring is cmdk's own `defaultFilter`.
// Not reproduced: a controlled `value` (selected item), `onValueChange` on the root when the highlight is set from outside, `disablePointerSelection`, `vimBindings`, and Home/End on the root.
export const Command = Html.component({
  name: 'UiCommand',
  props: CommandProps,
  model: CommandModel,
  message: CommandMessage,
  events: CommandEvents,
}).make({
  init: () => ({ search: '' }),
  update: {
    UpdatedCommandSearch: ($, { search }) =>
      $.props.search === undefined
        ? $.evolve({ search }).emit(CommandEvents.Typed({ search }))
        : $.emit(CommandEvents.Typed({ search })),
    PickedCommandItem: ($, { value }) => $.emit(CommandEvents.Picked({ value })),
    HighlightedCommandItem: ($, { value }) => $.emit(CommandEvents.Highlighted({ value })),
  },
  parts: (p, model) => {
    const search = p.props.search ?? model.search
    const layout = commandLayout(p.props.items, search, p.props.shouldFilter !== false)
    const shown = layout.flatMap((segment) => segment.items)
    return p.child(KitAutocomplete, {
      props: {
        open: false,
        inline: true,
        value: search,
        items: shown.map((item) => ({ value: item.value, label: item.value, disabled: item.disabled })),
        filter: 'none',
        mode: 'none',
        autoHighlight: 'always',
        loopFocus: p.props.loop ?? false,
        id: p.props.id,
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Updated: ({ value, reason }) => {
          if (reason === 'item-press') {
            return CommandMessage.PickedCommandItem({ value })
          }
          return reason === 'input-change' || reason === 'input-clear'
            ? CommandMessage.UpdatedCommandSearch({ search: value })
            : undefined
        },
        Highlighted: ({ value }) => CommandMessage.HighlightedCommandItem({ value }),
        Settled: () => undefined,
      },
      parts: (autocomplete) => ({ ...autocomplete, search, layout, shown, label: p.props.label, inputId: p.props.id }),
    })
  },
})

export type CommandParts = Component.Headless.Parts<typeof Command>

const SR_ONLY = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: '0',
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  borderWidth: '0',
} as const

// The root element with cmdk's attributes and its sr-only label; chain the children on it:
// `CommandRoot(h, command, { class }).children(CommandInput(...), CommandList(...))`.
export const CommandRoot = <Msg>(h: Html.H<Msg>, command: CommandParts, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ tabindex: '-1', 'cmdk-root': '', 'data-slot': 'command' })
    .class(cn('bg-popover text-popover-foreground flex h-full w-full flex-col overflow-hidden rounded-md', input?.class))
    .children(
      h.label.attrs({ 'cmdk-label': '', for: command.inputId }).style(SR_ONLY).children(command.label ?? ''),
    )

// `disabled` is cmdk's `CommandInput` `disabled`; `onKeydown` its `onKeyDown`: a message cancels the key's default.
export const CommandInput = <Msg>(
  h: Html.H<Msg>,
  command: CommandParts,
  input?: {
    readonly class?: string | undefined
    readonly placeholder?: string | undefined
    readonly disabled?: boolean | undefined
    // The `aria-label` cmdk's `CommandInput` took through its props.
    readonly ariaLabel?: string | undefined
    readonly onKeydown?: ((key: Html.KeyPayload) => Msg | undefined) | undefined
  },
) => {
  const field = command
    .input(
      h.input.attrs({
        'data-slot': 'command-input',
        'cmdk-input': '',
        type: 'text',
        placeholder: input?.placeholder,
      }),
    )
    .attr('aria-autocomplete', 'list')
    .attr('aria-label', input?.ariaLabel)
    .class(
      cn(
        'placeholder:text-muted-foreground flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
        input?.class,
      ),
    )
    .disabled(input?.disabled ?? false)
  return h.div
    .attrs({ 'data-slot': 'command-input-wrapper' })
    .class('flex h-9 items-center gap-2 border-b px-3')
    .children(
      Icon(h, 'SearchIcon', Search, { class: 'size-4 shrink-0 opacity-50' }),
      input?.onKeydown === undefined ? field : field.on('keydown', input.onKeydown, { preventDefault: true }),
    )
}

export const CommandList = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  command: CommandParts,
  input: { readonly class?: string | undefined; readonly children: C },
) =>
  command
    .list(
      h.div.attrs({ 'data-slot': 'command-list', 'cmdk-list': '', tabindex: '-1', 'aria-label': 'Suggestions' }),
    )
    .class(cn('max-h-[500px] scroll-py-1 overflow-x-hidden overflow-y-auto', input.class))
    .children(h.div.attrs({ 'cmdk-list-sizer': '' }).children(input.children))

// `undefined` while an item matches, as cmdk's `Command.Empty` rendered nothing then.
export const CommandEmpty = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  command: CommandParts,
  input: { readonly class?: string | undefined; readonly children: C },
) =>
  command.shown.length === 0
    ? h.div
        .attrs({ 'data-slot': 'command-empty', 'cmdk-empty': '', role: 'presentation' })
        // The React `className` replaced these classes (the props spread came after them).
        .class(input.class ?? 'py-6 text-center text-sm')
        .children(input.children)
    : undefined

// `group` is the `group` of the items inside, as listed in the owner's `items`; the heading's id comes from it.
export const CommandGroup = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly group: string
    readonly heading?: string | undefined
    readonly class?: string | undefined
    readonly children: C
  },
) => {
  const headingId = `cmdk-group-heading-${input.group}`
  return h.div
    .attrs({
      'data-slot': 'command-group',
      'cmdk-group': '',
      role: 'presentation',
      'data-value': input.heading ?? input.group,
    })
    .class(
      cn(
        'text-foreground [&_[cmdk-group-heading]]:text-muted-foreground overflow-hidden p-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium',
        input.class,
      ),
    )
    .children(
      input.heading !== undefined && input.heading !== ''
        ? h.div.attrs({ 'cmdk-group-heading': '', 'aria-hidden': 'true', id: headingId }).children(input.heading)
        : null,
      h.div
        .attrs({
          'cmdk-group-items': '',
          role: 'group',
          'aria-labelledby': input.heading !== undefined && input.heading !== '' ? headingId : undefined,
        })
        .children(input.children),
    )
}

// `undefined` while there is a search, as cmdk hides its separators then.
export const CommandSeparator = <Msg>(
  h: Html.H<Msg>,
  command: CommandParts,
  input?: { readonly class?: string | undefined },
) =>
  command.search === ''
    ? h.div
        .attrs({ 'data-slot': 'command-separator', 'cmdk-separator': '', role: 'separator' })
        .class(cn('bg-border -mx-1 h-px', input?.class))
    : undefined

const startsOnDisabledItem = (command: CommandParts, value: string) => {
  const first = command.shown[0]
  return (
    first !== undefined &&
    first.disabled === true &&
    command.highlighted === first.value &&
    command.shown.find((item) => item.disabled !== true)?.value === value
  )
}

export const CommandItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  command: CommandParts,
  input: {
    readonly value: string
    readonly disabled?: boolean | undefined
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  command
    .item({
      element: h.div
        .attrs({ 'data-slot': 'command-item', 'cmdk-item': '', 'data-value': input.value })
        .class(
          cn(
            "data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground data-[selected=true]:[&_svg:not([class*='text-'])]:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            input.class,
          ),
        )
        .onMount(HighlightFirstEnabledItem({ active: startsOnDisabledItem(command, input.value) })),
      value: input.value,
    })
    // After the part, which writes its own `data-disabled` and `data-highlighted`: cmdk's classes key on `true` and `false`.
    .attrs({
      'aria-disabled': String(input.disabled === true),
      'aria-selected': String(command.highlighted === input.value),
      'data-disabled': String(input.disabled === true),
      'data-selected': String(command.highlighted === input.value),
    })
    .children(input.children)

export const CommandShortcut = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.span.attrs({ 'data-slot': 'command-shortcut' }).class(cn('text-muted-foreground ml-auto text-xs tracking-widest', input?.class))

export const CommandDialogProps = Schema.Struct({
  ...DialogProps.fields,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  class: Schema.optional(Schema.String),
  showCloseButton: Schema.optional(Schema.Boolean),
})

const COMMAND_CLASS =
  '[&_[cmdk-group-heading]]:text-muted-foreground **:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5'

// A command palette in a dialog (cmdk's `CommandDialog`): the dialog's props, plus the command's, and `view` draws what goes inside the `Command` from its parts.
// `CommandDialog(h, { key, props: { open, ...CommandProps }, onEmit: { RequestedOpen, RequestedClose, Typed, Picked, Highlighted }, view: (command) => [CommandInput(h, command), CommandList(h, command, {...})] })`.
// The sr-only title and description are drawn inside the dialog's content (they sat beside it in cmdk's tree), where the kit links them to the dialog.
export const CommandDialog = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly props: typeof CommandDialogProps.Type & typeof CommandProps.Type
    readonly onEmit: {
      readonly RequestedOpen: () => Msg | undefined
      readonly RequestedClose: () => Msg | undefined
      readonly Typed: (event: { readonly search: string }) => Msg | undefined
      readonly Picked: (event: { readonly value: string }) => Msg | undefined
      readonly Highlighted: (event: { readonly value: string | null }) => Msg | undefined
    }
    readonly view: (command: CommandParts) => C
  },
) =>
  Dialog(h, {
    key: input.key,
    props: { open: input.props.open, defaultOpen: input.props.defaultOpen, modal: input.props.modal },
    onEmit: { RequestedOpen: input.onEmit.RequestedOpen, RequestedClose: () => input.onEmit.RequestedClose() },
    view: (dialog) =>
      DialogContent(h, dialog, {
        class: cn('overflow-hidden p-0', input.props.class),
        showCloseButton: input.props.showCloseButton ?? true,
        children: [
          DialogHeader(h, { class: 'sr-only' }).onMount(SelectFocusedSearch()).children(
            DialogTitle(h, dialog).children(input.props.title ?? 'Command Palette'),
            DialogDescription(h, dialog).children(input.props.description ?? 'Search for a command to run...'),
          ),
          Command(h, {
            props: {
              items: input.props.items,
              search: input.props.search,
              shouldFilter: input.props.shouldFilter,
              loop: input.props.loop,
              id: input.props.id,
              label: input.props.label,
            },
            onEmit: {
              Typed: input.onEmit.Typed,
              Picked: input.onEmit.Picked,
              Highlighted: input.onEmit.Highlighted,
            },
            view: (command) => CommandRoot(h, command, { class: COMMAND_CLASS }).children(input.view(command)),
          }),
        ],
      }) ?? h.text(''),
  })

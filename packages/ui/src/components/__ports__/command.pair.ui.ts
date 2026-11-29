import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  type CommandParts,
  CommandList,
  CommandRoot,
  CommandSeparator,
  CommandShortcut,
} from '../command.ui'

const items = [
  { value: 'Calendar', group: 'Suggestions' },
  { value: 'Search Emoji', group: 'Suggestions' },
  { value: 'Calculator', group: 'Suggestions', disabled: true },
  { value: 'Profile', group: 'Settings' },
  { value: 'Billing', group: 'Settings' },
  { value: 'Settings', group: 'Settings' },
]

const shortcuts = new Map([
  ['Profile', '⌘P'],
  ['Billing', '⌘B'],
  ['Settings', '⌘S'],
])

export const CommandPairDemo = Html.component({
  name: 'CommandPairDemo',
  props: Schema.Struct({
    search: Schema.optional(Schema.String),
    dialog: Schema.optional(Schema.Boolean),
    shouldFilter: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ search: Schema.String, picked: Schema.String }),
  message: Schema.Union([
    Schema.TaggedStruct('TypedSearch', { search: Schema.String }),
    Schema.TaggedStruct('PickedItem', { value: Schema.String }),
    Schema.TaggedStruct('RequestedClose', {}),
  ]),
}).make({
  init: ($) => $.set({ search: $.props.search ?? '', picked: '' }),
  update: {
    TypedSearch: ($, { search }) => $.evolve({ search }),
    PickedItem: ($, { value }) => $.evolve({ picked: value }),
    RequestedClose: ($) => $.model,
  },
  view: (h, model) => {
    const body = (command: CommandParts) => [
      CommandInput(h, command, { placeholder: 'Type a command or search...' }),
      CommandList(h, command, {
        children: [
          CommandEmpty(h, command, { children: ['No results found.'] }),
          ...command.layout.flatMap((segment, index) => [
            index > 0 ? CommandSeparator(h, command) : undefined,
            CommandGroup(h, {
              group: segment.group ?? 'loose',
              heading: segment.group ?? undefined,
              children: segment.items.map((item) =>
                CommandItem(h, command, { value: item.value, disabled: item.disabled, children: [item.value] }).children(
                  shortcuts.has(item.value) ? CommandShortcut(h).children(shortcuts.get(item.value) ?? '') : undefined,
                ),
              ),
            }).key(segment.group ?? 'loose'),
          ]),
        ],
      }),
    ]
    if (h.props.dialog === true) {
      return CommandDialog(h, {
        props: { open: true, items, search: h.props.search },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => ({ _tag: 'RequestedClose' }),
          Typed: () => undefined,
          Picked: ({ value }) => ({ _tag: 'PickedItem', value }),
          Highlighted: () => undefined,
        },
        view: body,
      })
    }
    return Command(h, {
      props: { items, search: h.props.search, shouldFilter: h.props.shouldFilter },
      onEmit: {
        Typed: ({ search }) => ({ _tag: 'TypedSearch', search }),
        Picked: ({ value }) => ({ _tag: 'PickedItem', value }),
        Highlighted: () => undefined,
      },
      view: (command) => CommandRoot(h, command, { class: 'w-80 rounded-md border' }).children(body(command)),
    })
  },
})

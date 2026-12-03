import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { ChevronsUpDown } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Checkbox } from './checkbox.ui'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandRoot } from './command.ui'
import { Popover, PopoverContent, PopoverTrigger } from './popover.ui'

export interface UserOption {
  id: string
  name: string
  /** Optional secondary line (e.g. email) shown under the name to disambiguate identical display names. */
  description?: string
  avatarUrl?: string
  initials?: string
}

const UserOptionSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Optional secondary line (e.g. email) shown under the name to disambiguate identical display names. */
  description: Schema.optional(Schema.String),
  avatarUrl: Schema.optional(Schema.String),
  initials: Schema.optional(Schema.String),
})

export const UserMultiSelectProps = Schema.Struct({
  users: Schema.Array(UserOptionSchema),
  // The ids in the selection's order: React held a `Set`, and a Set keeps its insertion order.
  selectedIds: Schema.Array(Schema.String),
  placeholder: Schema.optional(Schema.String),
  searchPlaceholder: Schema.optional(Schema.String),
  emptyMessage: Schema.optional(Schema.String),
  class: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
})

export const UserMultiSelectEvents = UiSchema.TaggedEnum({
  // `onSelectionChange(new Set(selectedIds))`.
  ChangedSelection: { selectedIds: Schema.Array(Schema.String) },
})

const UserMultiSelectMessage = UiSchema.TaggedEnum({
  ChangedPopoverOpen: { open: Schema.Boolean },
  PickedUser: { id: Schema.String },
  ClickedClearAll: {},
})

// One group holds every user: cmdk's group had no heading.
const USER_GROUP = 'users'

const triggerLabelOf = (selectedCount: number, placeholder: string) => {
  if (selectedCount === 0) {
    return placeholder
  }
  return selectedCount === 1 ? '1 User' : `${selectedCount} Users`
}

// A combobox button over a popover with a searchable, checkable list of users. The popup is drawn before its trigger in a `contents` wrapper, as a top-layer popup can't sit inside the trigger button.
// Draw it as `UserMultiSelect(h, { props: { users, selectedIds, placeholder?, searchPlaceholder?, emptyMessage?, class?, disabled? }, onEmit: { ChangedSelection: ({ selectedIds }) => msg } })`.
export const UserMultiSelect = Html.component({
  name: 'UserMultiSelect',
  props: UserMultiSelectProps,
  model: Schema.Struct({ open: Schema.Boolean, triggerId: Schema.String }),
  message: UserMultiSelectMessage,
  events: UserMultiSelectEvents,
}).make({
  // The kit places the popup against a trigger by id: without an explicit one it can land at the top-left corner.
  init: () => ({ open: false, triggerId: `user-multi-select-${crypto.randomUUID()}` }),
  update: {
    ChangedPopoverOpen: ($, { open }) => $.evolve({ open }),
    PickedUser: ($, { id }) => {
      const next = new Set($.props.selectedIds)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return $.emit(UserMultiSelectEvents.ChangedSelection({ selectedIds: [...next] }))
    },
    ClickedClearAll: ($) => $.emit(UserMultiSelectEvents.ChangedSelection({ selectedIds: [] })),
  },
  view: (h, model) => {
    const {
      users,
      placeholder = 'Filter by user...',
      searchPlaceholder = 'Search users...',
      emptyMessage = 'No users found',
      disabled = false,
    } = h.props
    const selected = new Set(h.props.selectedIds)
    const selectedCount = selected.size
    const displayAvatars = users.filter((user) => selected.has(user.id)).slice(0, 5)
    const usersById = new Map(users.map((user) => [user.id, user]))

    return Popover(h, {
      props: { open: model.open, align: 'start', sideOffset: 4, triggerId: model.triggerId },
      onEmit: { ChangedOpen: ({ open }) => UserMultiSelectMessage.ChangedPopoverOpen({ open }) },
      view: (popover) =>
        h.div.class('contents').children(
          PopoverContent(h, popover, {
            class: 'w-auto min-w-[var(--anchor-width)] max-w-[var(--available-width)] p-0',
            children: [
              Command(h, {
                props: {
                  items: users.map((user) => ({
                    value: user.id,
                    keywords: user.description ? [user.name, user.description] : [user.name],
                    group: USER_GROUP,
                  })),
                },
                onEmit: {
                  Typed: () => undefined,
                  Picked: ({ value }) => UserMultiSelectMessage.PickedUser({ id: value }),
                  Highlighted: () => undefined,
                },
                view: (command) =>
                  CommandRoot(h, command).children(
                    CommandInput(h, command, { placeholder: searchPlaceholder }),
                    CommandList(h, command, {
                      children: [
                        CommandEmpty(h, command, {
                          children: [users.length === 0 ? 'No users available' : emptyMessage],
                        }),
                        command.shown.length === 0
                          ? undefined
                          : CommandGroup(h, {
                              group: USER_GROUP,
                              children: command.shown.map((item) => {
                                const user = usersById.get(item.value)
                                if (user === undefined) {
                                  return undefined
                                }
                                return CommandItem(h, command, {
                                  value: user.id,
                                  class: 'gap-2',
                                  children: [
                                    Checkbox(h, {
                                      key: user.id,
                                      checked: selected.has(user.id),
                                      class:
                                        'pointer-events-none [[data-selected=true]_&]:border-accent-foreground data-[state=checked]:[&_svg]:!text-primary-foreground',
                                      ariaHidden: true,
                                    }),
                                    user.avatarUrl
                                      ? h.img
                                          .attrs({ src: user.avatarUrl, alt: user.name })
                                          .class('h-5 w-5 shrink-0 object-cover')
                                      : user.initials
                                        ? h.div
                                            .class(
                                              'flex h-5 w-5 shrink-0 items-center justify-center bg-muted text-xs font-medium',
                                            )
                                            .children(user.initials)
                                        : null,
                                    h.span
                                      .class('flex min-w-0 flex-col')
                                      .children(
                                        h.span.class('truncate').children(user.name),
                                        user.description
                                          ? h.span
                                              .class(
                                                'truncate text-xs text-muted-foreground [[data-selected=true]_&]:text-accent-foreground',
                                              )
                                              .children(user.description)
                                          : null,
                                      ),
                                  ],
                                }).key(user.id)
                              }),
                            }).key(USER_GROUP),
                        selectedCount > 0
                          ? h.div
                              .class('border-t p-1')
                              .children(
                                Button(h, { variant: 'ghost', size: 'sm', class: 'w-full justify-center text-xs' })
                                  .on('click', UserMultiSelectMessage.ClickedClearAll(), { preventDefault: true })
                                  .children('Clear all'),
                              )
                          : null,
                      ],
                    }),
                  ),
              }),
            ],
          }),
          PopoverTrigger(
            popover,
            Button(h, {
              variant: 'outline',
              class: cn(
                'justify-between font-normal h-auto py-1.5 px-3 text-xs uppercase tracking-wider',
                h.props.class,
              ),
            }).disabled(disabled || users.length === 0),
          )
            .attrs({ id: model.triggerId, role: 'combobox', 'aria-expanded': String(model.open) })
            .children(
              h.div
                .class('flex items-center gap-2')
                .children(
                  selectedCount > 0
                    ? h.div.class('flex -space-x-1').children(
                        displayAvatars.map((user) =>
                          user.avatarUrl
                            ? h.img
                                .key(user.id)
                                .attrs({ src: user.avatarUrl, alt: user.name })
                                .class('h-5 w-5 shrink-0 object-cover border border-background')
                            : h.div
                                .key(user.id)
                                .class(
                                  'flex h-5 w-5 shrink-0 items-center justify-center bg-muted text-[10px] font-medium border border-background',
                                )
                                .children(user.initials),
                        ),
                      )
                    : null,
                  h.span.children(triggerLabelOf(selectedCount, placeholder)),
                ),
              Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'ml-2 h-3 w-3 shrink-0 opacity-50' }),
            ),
        ),
    })
  },
})

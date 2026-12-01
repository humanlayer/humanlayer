import type { Component, View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  Menu as KitMenu,
  MenuChangeReason,
  MenuInteraction,
  MenuItem,
  type MenuTriggerOptions,
} from '@effect/ui-kit/Menu'
import { PositionerFields } from '@effect/ui-kit/Positioning'
import { Schema } from 'effect'
import { Check, ChevronRight, Circle } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const DEFAULT_SIDE_OFFSET = 4

export type DropdownMenuParts = Component.Headless.Parts<typeof KitMenu>

const DropdownMenuMessage = UiSchema.TaggedEnum({
  RequestedOpenDropdownMenu: {},
  RequestedCloseDropdownMenu: {},
  PickedDropdownMenuItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

export const DropdownMenuEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

// Radix's `open`/`modal`/`loop`/`sideOffset`, plus the kit's `items`: the kit cannot read items from the markup, so the consumer lists every item (value, label for typeahead, disabled, checked) in draw order.
export const DropdownMenuProps = Schema.Struct({
  ...PositionerFields,
  open: Schema.optional(Schema.Boolean),
  items: Schema.Array(MenuItem),
  modal: Schema.optional(Schema.Boolean),
  loop: Schema.optional(Schema.Boolean),
  // Only for a submenu: the value of the parent's item that opens it.
  parentItem: Schema.optional(Schema.String),
  // For a trigger drawn outside the owner's view (the kit's `MenuTrigger`): the popup's `id`, the trigger's `id`, and how the trigger opened the menu.
  id: Schema.optional(Schema.String),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  openMethod: Schema.optional(MenuInteraction),
  openReason: Schema.optional(MenuChangeReason),
})

const DropdownMenuModel = Schema.Struct({ open: Schema.Boolean })

// Radix's DropdownMenu keeps its own open state when `open` is not given; the kit's Menu is controlled. This owner holds it. A given `open` wins, and the owner only reports the request.
export const DropdownMenu = Html.component({
  name: 'UiDropdownMenu',
  props: DropdownMenuProps,
  model: DropdownMenuModel,
  message: DropdownMenuMessage,
  events: DropdownMenuEvents,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenDropdownMenu: ($) => $.evolve({ open: true }).emit(DropdownMenuEvents.RequestedOpen()),
    RequestedCloseDropdownMenu: ($) => $.evolve({ open: false }).emit(DropdownMenuEvents.RequestedClose()),
    PickedDropdownMenuItem: ($, { value, checked }) => $.evolve({}).emit(DropdownMenuEvents.Picked({ value, checked })),
  },
  parts: (p, model) =>
    p.child(KitMenu, {
      props: {
        open: p.props.open ?? model.open,
        items: p.props.items,
        modal: p.props.modal ?? false,
        loopFocus: p.props.loop ?? false,
        id: p.props.id,
        triggerId: p.props.triggerId,
        openMethod: p.props.openMethod,
        openReason: p.props.openReason,
        side: p.props.side,
        align: p.props.align,
        sideOffset: p.props.sideOffset ?? DEFAULT_SIDE_OFFSET,
        alignOffset: p.props.alignOffset,
        // Radix keeps the alignment and slides the menu along the trigger's edge; the kit's default tries the other alignment first.
        collisionAvoidance: p.props.collisionAvoidance ?? { align: 'shift', fallbackAxisSide: 'none' },
        collisionBoundary: p.props.collisionBoundary,
        collisionPadding: p.props.collisionPadding ?? 0,
        sticky: p.props.sticky,
        arrowPadding: p.props.arrowPadding,
        positionMethod: p.props.positionMethod ?? 'fixed',
        disableAnchorTracking: p.props.disableAnchorTracking,
        anchor: p.props.anchor,
        topLayer: p.props.topLayer,
      },
      onEmit: {
        RequestedOpen: () => DropdownMenuMessage.RequestedOpenDropdownMenu(),
        RequestedClose: () => DropdownMenuMessage.RequestedCloseDropdownMenu(),
        Picked: ({ value, checked }) => DropdownMenuMessage.PickedDropdownMenuItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      parts: (menu) => menu,
    }),
})

// A submenu (Radix `DropdownMenuSub`): a menu drawn inside the parent's content, opened by hovering or by the arrow key towards it. Give it `parentItem`, the value of the parent's item that holds `DropdownMenuSubTrigger`.
export const DropdownMenuSub = Html.component({
  name: 'UiDropdownMenuSub',
  props: DropdownMenuProps,
  model: DropdownMenuModel,
  message: DropdownMenuMessage,
  events: DropdownMenuEvents,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenDropdownMenu: ($) => $.evolve({ open: true }).emit(DropdownMenuEvents.RequestedOpen()),
    RequestedCloseDropdownMenu: ($) => $.evolve({ open: false }).emit(DropdownMenuEvents.RequestedClose()),
    PickedDropdownMenuItem: ($, { value, checked }) => $.evolve({}).emit(DropdownMenuEvents.Picked({ value, checked })),
  },
  parts: (p, model) =>
    p.child(KitMenu, {
      props: {
        open: p.props.open ?? model.open,
        items: p.props.items,
        parentItem: p.props.parentItem,
        loopFocus: p.props.loop ?? false,
        side: p.props.side,
        align: p.props.align,
        sideOffset: p.props.sideOffset,
        alignOffset: p.props.alignOffset,
        collisionAvoidance: p.props.collisionAvoidance,
        collisionBoundary: p.props.collisionBoundary,
        collisionPadding: p.props.collisionPadding ?? 0,
        sticky: p.props.sticky,
        arrowPadding: p.props.arrowPadding,
        positionMethod: p.props.positionMethod ?? 'fixed',
        disableAnchorTracking: p.props.disableAnchorTracking,
        anchor: p.props.anchor,
        topLayer: p.props.topLayer,
      },
      onEmit: {
        RequestedOpen: () => DropdownMenuMessage.RequestedOpenDropdownMenu(),
        RequestedClose: () => DropdownMenuMessage.RequestedCloseDropdownMenu(),
        Picked: ({ value, checked }) => DropdownMenuMessage.PickedDropdownMenuItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      parts: (menu) => menu,
    }),
})

const stateOf = (menu: DropdownMenuParts) => (menu.open ? 'open' : 'closed')

// The trigger: `DropdownMenuTrigger(menu, h.button)` or, for Radix `asChild`, `DropdownMenuTrigger(menu, Button(h, {...}))`. The part is applied last, so its attributes win as Radix's Slot made them.
export const DropdownMenuTrigger = <B extends View.PartTarget<'button'>>(
  menu: DropdownMenuParts,
  element: B,
  options?: MenuTriggerOptions,
): ReturnType<B['attr']> =>
  menu.trigger({ ...options, element }).attrs({
    'data-slot': 'dropdown-menu-trigger',
    'data-state': stateOf(menu),
  })

// The popup with shadcn's classes. Draw it immediately BEFORE the trigger, inside the trigger's parent element.
export const DropdownMenuContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  options: {
    readonly class?: string | undefined
    // Radix passes any prop on to the content element: `aria-label` is the one a consumer sets.
    readonly ariaLabel?: string | undefined
    readonly children: C
  },
) =>
  menu.positioner(h.div.class('ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent')).children(
    menu
      .popup(
        h.div
          .attrs({
            'data-slot': 'dropdown-menu-content',
            'data-state': stateOf(menu),
            'data-orientation': 'vertical',
            'aria-label': options.ariaLabel,
          })
          .class(
            cn(
              'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 max-h-(--available-height) min-w-[8rem] origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md',
              options.class,
            ),
          )
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

export const DropdownMenuGroup = <Msg>(h: Html.H<Msg>) =>
  h.div.attrs({ 'data-slot': 'dropdown-menu-group', role: 'group' })

const insetAttribute = (inset: boolean | undefined) => (inset === undefined ? undefined : String(inset))

export const DropdownMenuItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  options: {
    readonly value: string
    readonly inset?: boolean | undefined
    readonly variant?: 'default' | 'destructive' | undefined
    readonly class?: string | undefined
    readonly closeOnClick?: boolean | undefined
    readonly children: C
  },
) =>
  menu
    .item({
      element: h.div
        .attrs({
          'data-slot': 'dropdown-menu-item',
          'data-inset': insetAttribute(options.inset),
          'data-variant': options.variant ?? 'default',
        })
        .class(
          cn(
            "cursor-pointer focus:bg-accent focus:text-accent-foreground focus:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground focus:[&_[data-slot='keyboard-shortcut']]:text-accent! focus:[&_svg:not([class*='text-'])]:text-accent-foreground data-[highlighted]:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground data-[highlighted]:[&_[data-slot='keyboard-shortcut']]:text-accent! data-[highlighted]:[&_svg:not([class*='text-'])]:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            options.class,
          ),
        ),
      value: options.value,
      closeOnClick: options.closeOnClick,
    })
    .children(options.children)

const stateOfChecked = (checked: boolean) => (checked ? 'checked' : 'unchecked')

// `checked` must match the item's entry in the owner's `items`; the owner emits `Picked({ value, checked })` with the new state and the consumer writes it back.
export const DropdownMenuCheckboxItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  options: {
    readonly value: string
    readonly checked: boolean
    readonly class?: string | undefined
    readonly closeOnClick?: boolean | undefined
    readonly children: C
  },
) =>
  menu
    .checkboxItem({
      element: h.div
        .attrs({
          'data-slot': 'dropdown-menu-checkbox-item',
          'data-state': stateOfChecked(options.checked),
        })
        .class(
          cn(
            "focus:bg-accent focus:text-accent-foreground focus:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground focus:[&_[data-slot='keyboard-shortcut']]:text-accent! data-[highlighted]:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground data-[highlighted]:[&_[data-slot='keyboard-shortcut']]:text-accent! relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            options.class,
          ),
        ),
      value: options.value,
      // Radix closes the menu on every kind of item.
      closeOnClick: options.closeOnClick ?? true,
    })
    .children(
      h.span
        .class('pointer-events-none absolute left-2 flex size-3.5 items-center justify-center')
        .children(
          menu
            .checkboxItemIndicator({ element: h.span.attrs({ 'data-state': 'checked' }), value: options.value })
            ?.children(Icon(h, 'Check', Check, { class: 'size-4' })),
        ),
      options.children,
    )

export const DropdownMenuRadioGroup = <Msg>(h: Html.H<Msg>, menu: DropdownMenuParts) =>
  menu.radioGroup(h.div.attrs({ 'data-slot': 'dropdown-menu-radio-group' }))

export const DropdownMenuRadioItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  options: {
    readonly value: string
    readonly checked: boolean
    readonly class?: string | undefined
    readonly closeOnClick?: boolean | undefined
    readonly children: C
  },
) =>
  menu
    .radioItem({
      element: h.div
        .attrs({
          'data-slot': 'dropdown-menu-radio-item',
          'data-state': stateOfChecked(options.checked),
        })
        .class(
          cn(
            "focus:bg-accent focus:text-accent-foreground focus:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground focus:[&_[data-slot='keyboard-shortcut']]:text-accent! data-[highlighted]:[&_.text-muted-foreground:not([data-slot='keyboard-shortcut'])]:text-accent-foreground data-[highlighted]:[&_[data-slot='keyboard-shortcut']]:text-accent! relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            options.class,
          ),
        ),
      value: options.value,
      closeOnClick: options.closeOnClick ?? true,
    })
    .children(
      h.span
        .class('pointer-events-none absolute left-2 flex size-3.5 items-center justify-center')
        .children(
          menu
            .radioItemIndicator({ element: h.span.attrs({ 'data-state': 'checked' }), value: options.value })
            ?.children(Icon(h, 'Circle', Circle, { class: 'size-2 fill-current' })),
        ),
      options.children,
    )

export const DropdownMenuLabel = <Msg>(
  h: Html.H<Msg>,
  options?: { readonly inset?: boolean | undefined; readonly class?: string | undefined },
) =>
  h.div
    .attrs({ 'data-slot': 'dropdown-menu-label', 'data-inset': insetAttribute(options?.inset) })
    .class(cn('px-2 py-1.5 text-sm font-medium data-[inset]:pl-8', options?.class))

export const DropdownMenuSeparator = <Msg>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  options?: { readonly class?: string | undefined },
) =>
  menu.separator(h.div.attrs({ 'data-slot': 'dropdown-menu-separator' }).class(cn('bg-border -mx-1 my-1 h-px', options?.class)))

export const DropdownMenuShortcut = <Msg>(h: Html.H<Msg>, options?: { readonly class?: string | undefined }) =>
  h.span
    .attrs({ 'data-slot': 'dropdown-menu-shortcut' })
    .class(cn('text-muted-foreground ml-auto text-xs tracking-widest', options?.class))

// The submenu's trigger item, inside the parent's content: `parent` is the parent menu's parts, `sub` the submenu's, `value` the parent item's value (the submenu's `parentItem`).
export const DropdownMenuSubTrigger = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  parent: DropdownMenuParts,
  sub: DropdownMenuParts,
  options: {
    readonly value: string
    readonly inset?: boolean | undefined
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  parent
    .item({
      element: sub.submenuTrigger(
        h.div
          .attrs({
            'data-slot': 'dropdown-menu-sub-trigger',
            'data-inset': insetAttribute(options.inset),
            'data-state': stateOf(sub),
          })
          .class(
            cn(
              'focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[inset]:pl-8',
              options.class,
            ),
          ),
      ),
      value: options.value,
      closeOnClick: false,
    })
    .children(options.children, Icon(h, 'ChevronRight', ChevronRight, { class: 'ml-auto size-4' }))

// The submenu's popup. Draw it with its trigger in one closure: the kit places the submenu's positioner inside the element the closure returns.
export const DropdownMenuSubContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  sub: DropdownMenuParts,
  options: {
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  sub.positioner(h.div.class('ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent')).children(
    sub
      .popup(
        h.div
          .attrs({
            'data-slot': 'dropdown-menu-sub-content',
            'data-state': stateOf(sub),
            'data-orientation': 'vertical',
          })
          .class(
            cn(
              'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--transform-origin) overflow-hidden rounded-md border p-1 shadow-lg',
              options.class,
            ),
          )
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

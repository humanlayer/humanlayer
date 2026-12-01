import type { Component, View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Menu as KitMenu, MenuItem } from '@effect/ui-kit/Menu'
import { Menubar as KitMenubar } from '@effect/ui-kit/Menubar'
import { Schema } from 'effect'
import { Check, ChevronRight, Circle } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

// Radix's `--radix-menubar-content-transform-origin` is the kit's `--transform-origin`.
const CONTENT_CLASS =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[12rem] origin-(--transform-origin) overflow-hidden border p-1 shadow-md'
const SUB_CONTENT_CLASS =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--transform-origin) overflow-hidden border p-1 shadow-lg'
const TRIGGER_CLASS =
  'focus:bg-background focus:text-foreground data-[state=open]:bg-background data-[state=open]:text-foreground flex h-7 cursor-default items-center gap-1.5 px-2 py-0 text-xs font-medium whitespace-nowrap uppercase tracking-wider outline-none select-none focus-visible:ring-[2px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*=size-])]:size-4 [&_svg]:shrink-0'
const ITEM_CLASS =
  "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 px-2 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
const CHECKABLE_ITEM_CLASS =
  "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 py-1.5 pr-2 pl-8 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
const SUB_TRIGGER_CLASS =
  'focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground flex cursor-default items-center gap-2 px-2 py-1.5 text-sm outline-none select-none data-[inset]:pl-8'
const INDICATOR_CLASS = 'pointer-events-none absolute left-2 flex size-3.5 items-center justify-center'
// The positioner is a top-layer popover drawn in place: it takes what a child of <body> would have inherited, and drops the popover's own box.
const POSITIONER_CLASS = 'ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent'

const openState = (open: boolean) => (open ? 'open' : 'closed')
// React stringifies a boolean `data-*` value and leaves `undefined` out.
const flag = (value: boolean | undefined) => (value === undefined ? undefined : String(value))

const MenubarEvents = UiSchema.TaggedEnum({
  // Radix's `onValueChange`: the menu that asks to open, or `RequestedClose` for the open one to close.
  RequestedOpen: { value: Schema.String },
  RequestedClose: { value: Schema.String },
})

const MenubarMessage = UiSchema.TaggedEnum({
  RequestedOpenMenubarMenu: { value: Schema.String },
  RequestedCloseMenubarMenu: { value: Schema.String },
})

export const MenubarProps = Schema.Struct({
  // Radix's `value`: the open menu's `value`, `''` for none. When defined it wins and the owner only requests.
  value: Schema.optional(Schema.String),
  loop: Schema.optional(Schema.Boolean),
})

// Radix's Menubar keeps which menu is open; the kit's menus are controlled. This owner holds it and tells each `MenubarMenu` below it whether it is open.
export const Menubar = Html.component({
  name: 'UiMenubar',
  props: MenubarProps,
  model: Schema.Struct({ open: Schema.NullOr(Schema.String) }),
  message: MenubarMessage,
  events: MenubarEvents,
  shares: {
    value: ({ model, props }) => ({ open: props.value === undefined ? model.open : props.value || null }),
    schema: Schema.Struct({ open: Schema.NullOr(Schema.String) }),
    receives: ['RequestedOpenMenubarMenu', 'RequestedCloseMenubarMenu'],
  },
  restore: false,
}).make({
  init: () => ({ open: null }),
  update: {
    RequestedOpenMenubarMenu: ($, { value }) =>
      $.evolve({ open: $.props.value === undefined ? value : $.model.open }).emit(MenubarEvents.RequestedOpen({ value })),
    // A menu that closes because another opened can report after the other's open: clear only while it still names this menu.
    RequestedCloseMenubarMenu: ($, { value }) => {
      const current = $.props.value === undefined ? $.model.open : $.props.value || null
      return current === value
        ? $.evolve({ open: $.props.value === undefined ? null : $.model.open }).emit(MenubarEvents.RequestedClose({ value }))
        : $.model
    },
  },
  parts: (p) =>
    p.child(KitMenubar, {
      // Radix's menubar menus are not modal.
      props: { modal: false, loopFocus: p.props.loop },
      parts: (menubar) => menubar,
    }),
})

export type MenubarParts = Component.Headless.Parts<typeof Menubar>

// The bar: `MenubarRoot(h, menubar, { class }).children(MenubarMenu(...), ...)`.
export const MenubarRoot = <Msg>(h: Html.H<Msg>, menubar: MenubarParts, input?: { readonly class?: string | undefined }) =>
  menubar.root(h.div.attr('data-slot', 'menubar').class(cn('bg-muted/60 flex h-7 items-center gap-0 border p-0', input?.class)))

export const MenubarMenuProps = Schema.Struct({
  // Radix's `MenubarMenu value`: what the menubar's `value` is while this menu is open.
  value: Schema.String,
  // Every item the menu can draw, by value: the kit finds an item's label, state and keyboard order here.
  items: Schema.Array(MenuItem),
  disabled: Schema.optional(Schema.Boolean),
  align: Schema.optional(Schema.Literals(['start', 'center', 'end'])),
  alignOffset: Schema.optional(Schema.Number),
  sideOffset: Schema.optional(Schema.Number),
})

// Radix's items' `onSelect`, `onCheckedChange` and radio `onValueChange` are `Picked`, told apart by `value`.
export const MenubarMenuEvents = UiSchema.TaggedEnum({
  Picked: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

const MenubarMenuMessage = UiSchema.TaggedEnum({
  RequestedOpenMenu: {},
  RequestedCloseMenu: {},
  PickedMenuItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

// One menu of the bar. Draw it inside `MenubarRoot`, with a `key`, as
// `MenubarMenu(h, { key, props, view: (menu) => h.div.class('contents').children(MenubarContent(h, menu, ...), MenubarTrigger(h, menu).children('File')) })`:
// the kit's view returns one node, so the trigger and its popup share one element, and `contents` keeps it out of the bar's flex layout.
export const MenubarMenu = Html.component({
  name: 'UiMenubarMenu',
  props: MenubarMenuProps,
  model: Schema.Struct({}),
  message: MenubarMenuMessage,
  events: MenubarMenuEvents,
  reads: { menubar: Menubar },
}).make({
  init: () => ({}),
  update: {
    RequestedOpenMenu: ($) => $.send(Menubar, MenubarMessage.RequestedOpenMenubarMenu({ value: $.props.value })),
    RequestedCloseMenu: ($) => $.send(Menubar, MenubarMessage.RequestedCloseMenubarMenu({ value: $.props.value })),
    PickedMenuItem: ($, { value, checked }) => $.emit(MenubarMenuEvents.Picked({ value, checked })),
  },
  parts: (p) =>
    p.child(KitMenu, {
      props: {
        open: p.reads.menubar.open === p.props.value,
        items: p.props.items,
        disabled: p.props.disabled,
        align: p.props.align ?? 'start',
        alignOffset: p.props.alignOffset ?? -4,
        sideOffset: p.props.sideOffset ?? 8,
      },
      onEmit: {
        RequestedOpen: () => MenubarMenuMessage.RequestedOpenMenu(),
        RequestedClose: () => MenubarMenuMessage.RequestedCloseMenu(),
        Picked: ({ value, checked }) => MenubarMenuMessage.PickedMenuItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      parts: (menu) => menu,
    }),
})

export type MenubarMenuParts = Component.Headless.Parts<typeof MenubarMenu>

export const MenubarTrigger = <Msg>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts,
  input?: { readonly class?: string | undefined; readonly disabled?: boolean | undefined },
) =>
  menu
    .trigger({ element: h.button, disabled: input?.disabled })
    .attrs({ 'data-slot': 'menubar-trigger', 'data-state': openState(menu.open) })
    .class(cn(TRIGGER_CLASS, input?.class))

// The popup with shadcn's classes. Draw it immediately BEFORE the trigger, inside the menu's `contents` element (it is a top-layer popover, out of flow).
export const MenubarContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts,
  options: { readonly class?: string | undefined; readonly children: C },
) =>
  menu.positioner(h.div.class(POSITIONER_CLASS)).children(
    menu
      .popup(
        h.div
          .attrs({
            'data-slot': 'menubar-content',
            'data-state': openState(menu.open),
            'data-orientation': 'vertical',
          })
          .class(cn(CONTENT_CLASS, options.class))
          // Radix wrote `outline: none` on the focusable popup.
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

export const MenubarItem = <Msg>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts | MenubarSubParts,
  input: {
    readonly value: string
    readonly class?: string | undefined
    readonly inset?: boolean | undefined
    readonly variant?: 'default' | 'destructive' | undefined
  },
) =>
  menu
    .item({ element: h.div, value: input.value })
    .attrs({
      'data-slot': 'menubar-item',
      'data-inset': flag(input.inset),
      'data-variant': input.variant ?? 'default',
      'data-orientation': 'vertical',
    })
    .class(cn(ITEM_CLASS, input.class))

// Radix's `checked` is the item's `checked` in the menu's `items`; a click is `Picked({ value, checked })`.
export const MenubarCheckboxItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts | MenubarSubParts,
  input: { readonly value: string; readonly class?: string | undefined; readonly children: C },
) =>
  menu
    .checkboxItem({ element: h.div, value: input.value })
    .attrs({ 'data-slot': 'menubar-checkbox-item', 'data-orientation': 'vertical' })
    .class(cn(CHECKABLE_ITEM_CLASS, input.class))
    .children(
      h.span
        .class(INDICATOR_CLASS)
        .children(
          menu
            .checkboxItemIndicator({ element: h.span.attr('data-state', 'checked'), value: input.value })
            ?.children(Icon(h, 'Check', Check, { class: 'size-4' })),
        ),
      input.children,
    )

// A radio group is only a `role="group"`: which item is on is the item's `checked`, and a click is `Picked({ value })`.
export const MenubarRadioGroup = <Msg>(h: Html.H<Msg>, menu: MenubarMenuParts | MenubarSubParts) =>
  menu.radioGroup(h.div.attr('data-slot', 'menubar-radio-group'))

export const MenubarRadioItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts | MenubarSubParts,
  input: { readonly value: string; readonly class?: string | undefined; readonly children: C },
) =>
  menu
    .radioItem({ element: h.div, value: input.value })
    .attrs({ 'data-slot': 'menubar-radio-item', 'data-orientation': 'vertical' })
    .class(cn(CHECKABLE_ITEM_CLASS, input.class))
    .children(
      h.span
        .class(INDICATOR_CLASS)
        .children(
          menu
            .radioItemIndicator({ element: h.span.attr('data-state', 'checked'), value: input.value })
            ?.children(Icon(h, 'Circle', Circle, { class: 'size-2 fill-current' })),
        ),
      input.children,
    )

export const MenubarLabel = <Msg>(
  h: Html.H<Msg>,
  input: { readonly class?: string | undefined; readonly inset?: boolean | undefined },
) =>
  h.div
    .attrs({ 'data-slot': 'menubar-label', 'data-inset': flag(input.inset) })
    .class(cn('px-2 py-1.5 text-sm font-medium data-[inset]:pl-8', input.class))

export const MenubarSeparator = <Msg>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts | MenubarSubParts,
  input?: { readonly class?: string | undefined },
) => menu.separator(h.div.attr('data-slot', 'menubar-separator').class(cn('bg-border -mx-1 my-1 h-px', input?.class)))

export const MenubarShortcut = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.span
    .attr('data-slot', 'menubar-shortcut')
    .class(cn('text-muted-foreground ml-auto text-xs tracking-widest', input?.class))

export const MenubarGroup = <Msg>(h: Html.H<Msg>) => h.div.attrs({ 'data-slot': 'menubar-group', role: 'group' })

// Radix's Portal moved its children to <body>; the popup is already drawn in the top layer, so this returns them as they are.
export const MenubarPortal = <C>(children: C): C => children

export const MenubarSubProps = Schema.Struct({
  // The `value` of the parent's item that opens this submenu.
  parentItem: Schema.String,
  items: Schema.Array(MenuItem),
  open: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
})

export const MenubarSubEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

const MenubarSubMessage = UiSchema.TaggedEnum({
  RequestedOpenMenubarSub: {},
  RequestedCloseMenubarSub: {},
  PickedMenubarSubItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

// A submenu is a kit Menu drawn inside the parent's popup. Draw it as `h.div.class('contents').children(MenubarSubTrigger(...), MenubarSubContent(...))`
// inside the parent's `MenubarContent`: the kit's view returns one node, so the trigger item and its popup share one element.
export const MenubarSub = Html.component({
  name: 'UiMenubarSub',
  props: MenubarSubProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: MenubarSubMessage,
  events: MenubarSubEvents,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenMenubarSub: ($) => $.evolve({ open: $.props.open ?? true }).emit(MenubarSubEvents.RequestedOpen()),
    RequestedCloseMenubarSub: ($) => $.evolve({ open: $.props.open ?? false }).emit(MenubarSubEvents.RequestedClose()),
    PickedMenubarSubItem: ($, { value, checked }) => $.emit(MenubarSubEvents.Picked({ value, checked })),
  },
  parts: (p, model) =>
    p.child(KitMenu, {
      props: {
        open: p.props.open ?? model.open,
        items: p.props.items,
        parentItem: p.props.parentItem,
        disabled: p.props.disabled,
      },
      onEmit: {
        RequestedOpen: () => MenubarSubMessage.RequestedOpenMenubarSub(),
        RequestedClose: () => MenubarSubMessage.RequestedCloseMenubarSub(),
        Picked: ({ value, checked }) => MenubarSubMessage.PickedMenubarSubItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      parts: (submenu) => submenu,
    }),
})

export type MenubarSubParts = Component.Headless.Parts<typeof MenubarSub>

// The parent's item that opens the submenu; `children` come before the chevron.
export const MenubarSubTrigger = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  menu: MenubarMenuParts | MenubarSubParts,
  submenu: MenubarSubParts,
  input: {
    readonly value: string
    readonly class?: string | undefined
    readonly inset?: boolean | undefined
    readonly children: C
  },
) =>
  menu
    .item({ element: submenu.submenuTrigger(h.div), value: input.value })
    .attrs({
      'data-slot': 'menubar-sub-trigger',
      'data-inset': flag(input.inset),
      'data-state': openState(submenu.open),
      'data-orientation': 'vertical',
    })
    .class(cn(SUB_TRIGGER_CLASS, input.class))
    .children(input.children, Icon(h, 'ChevronRight', ChevronRight, { class: 'ml-auto size-4' }))

export const MenubarSubContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  submenu: MenubarSubParts,
  options: { readonly class?: string | undefined; readonly children: C },
) =>
  submenu.positioner(h.div.class(POSITIONER_CLASS)).children(
    submenu
      .popup(
        h.div
          .attrs({
            'data-slot': 'menubar-sub-content',
            'data-state': openState(submenu.open),
            'data-orientation': 'vertical',
          })
          .class(cn(SUB_CONTENT_CLASS, options.class))
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

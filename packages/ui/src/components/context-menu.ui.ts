import type { Component, View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Menu as KitMenu, MenuItem } from '@effect/ui-kit/Menu'
import { Schema } from 'effect'
import { Check, ChevronRight, Circle } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

// Radix's `--radix-context-menu-content-*` variables are the kit's `--transform-origin` and `--available-height`.
const SUB_CONTENT_CLASS =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 min-w-[8rem] origin-(--transform-origin) overflow-hidden rounded-md border p-1 shadow-lg'
const CONTENT_CLASS =
  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 max-h-(--available-height) min-w-[8rem] origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md border p-1 shadow-md'
const ITEM_CLASS =
  "focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
const CHECKABLE_ITEM_CLASS =
  "focus:bg-accent focus:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
const SUB_TRIGGER_CLASS =
  "focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
const INDICATOR_CLASS = 'pointer-events-none absolute left-2 flex size-3.5 items-center justify-center'
// The positioner is a top-layer popover drawn in place: it takes what a child of <body> would have inherited, and drops the popover's own box.
const POSITIONER_CLASS = 'ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent'

const openState = (open: boolean) => (open ? 'open' : 'closed')
// React stringifies a boolean `data-*` value and leaves `undefined` out.
const flag = (value: boolean | undefined) => (value === undefined ? undefined : String(value))

export const ContextMenuProps = Schema.Struct({
  // Every item the menu can draw, by value: the kit finds an item's label, state and keyboard order here.
  items: Schema.Array(MenuItem),
  // Radix's ContextMenu keeps its own open state; when this is defined it wins and the owner only requests.
  open: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  side: Schema.optional(Schema.Literals(['top', 'bottom', 'left', 'right'])),
  align: Schema.optional(Schema.Literals(['start', 'center', 'end'])),
  sideOffset: Schema.optional(Schema.Number),
  alignOffset: Schema.optional(Schema.Number),
})

// Radix's `onOpenChange` is `RequestedOpen` / `RequestedClose`; its items' `onSelect`, `onCheckedChange` and radio `onValueChange` are `Picked`, told apart by `value`.
export const ContextMenuEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

const ContextMenuMessage = UiSchema.TaggedEnum({
  RequestedOpenContextMenu: {},
  RequestedCloseContextMenu: {},
  PickedContextMenuItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

// Radix's ContextMenu keeps its own open state; the kit's is controlled. This owner holds it, so a consumer only draws the parts.
export const ContextMenu = Html.component({
  name: 'UiContextMenu',
  props: ContextMenuProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: ContextMenuMessage,
  events: ContextMenuEvents,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenContextMenu: ($) => $.evolve({ open: $.props.open ?? true }).emit(ContextMenuEvents.RequestedOpen()),
    RequestedCloseContextMenu: ($) =>
      $.evolve({ open: $.props.open ?? false }).emit(ContextMenuEvents.RequestedClose()),
    PickedContextMenuItem: ($, { value, checked }) => $.emit(ContextMenuEvents.Picked({ value, checked })),
  },
  parts: (p, model) =>
    p.child(KitMenu, {
      props: {
        open: p.props.open ?? model.open,
        items: p.props.items,
        disabled: p.props.disabled,
        // Radix's ContextMenuContent opens to the right of the pointer, flush with its top, and flips at an edge.
        side: p.props.side ?? 'right',
        align: p.props.align ?? 'start',
        sideOffset: p.props.sideOffset ?? 2,
        alignOffset: p.props.alignOffset ?? 0,
        collisionAvoidance: { side: 'flip', align: 'shift' },
      },
      onEmit: {
        RequestedOpen: () => ContextMenuMessage.RequestedOpenContextMenu(),
        RequestedClose: () => ContextMenuMessage.RequestedCloseContextMenu(),
        Picked: ({ value, checked }) => ContextMenuMessage.PickedContextMenuItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      // The kit's ContextMenu is this Menu with its `contextTrigger` as `trigger`.
      parts: (menu) => ({ ...menu, trigger: menu.contextTrigger }),
    }),
})

export type ContextMenuParts = Component.Headless.Parts<typeof ContextMenu>

// The trigger area, around Radix's `asChild` child (or its default `span`): `ContextMenuTrigger(h, contextMenu, h.button.children('Open'))`.
// The kit's trigger part takes only a div, so the child sits in a `contents` div that the right clicks bubble to; `contents` keeps the child the parent's flex or grid item.
// Radix's Slot gave the child the slot and state attributes, so the child carries them here.
export const ContextMenuTrigger = <Msg>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts,
  child: { readonly attrs: (attrs: { readonly [name: string]: string | undefined }) => View.Content<Msg> },
) =>
  contextMenu
    // `tabindex` is the kit's Tab stop for a keyboard user; the child is the one to Tab to, as Radix has it.
    .trigger(h.div.class('contents').attr('tabindex', '-1'))
    .children(child.attrs({ 'data-slot': 'context-menu-trigger', 'data-state': openState(contextMenu.open) }))

// The popup with shadcn's classes. Draw it immediately BEFORE the trigger, inside the trigger's parent element (it is a top-layer popover, out of flow):
// `h.li.children(ContextMenuContent(h, contextMenu, { children: [ContextMenuItem(h, contextMenu, { value: 'rename' }).children('Rename')] }), ContextMenuTrigger(contextMenu, h.button))`.
export const ContextMenuContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts,
  options: { readonly class?: string | undefined; readonly children: C },
) =>
  contextMenu.positioner(h.div.class(POSITIONER_CLASS)).children(
    contextMenu
      .popup(
        h.div
          .attrs({
            'data-slot': 'context-menu-content',
            'data-state': openState(contextMenu.open),
            'data-orientation': 'vertical',
          })
          .class(cn(CONTENT_CLASS, options.class))
          // Radix wrote `outline: none` on the focusable popup.
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

export const ContextMenuItem = <Msg>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts | ContextMenuSubParts,
  input: {
    readonly value: string
    readonly class?: string | undefined
    readonly inset?: boolean | undefined
    readonly variant?: 'default' | 'destructive' | undefined
  },
) =>
  contextMenu
    .item({ element: h.div, value: input.value })
    .attrs({
      'data-slot': 'context-menu-item',
      'data-inset': flag(input.inset),
      'data-variant': input.variant ?? 'default',
      'data-orientation': 'vertical',
    })
    .class(cn(ITEM_CLASS, input.class))

// Radix's `checked` is the item's `checked` in the menu's `items`; a click is `Picked({ value, checked })`.
export const ContextMenuCheckboxItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts | ContextMenuSubParts,
  input: { readonly value: string; readonly class?: string | undefined; readonly children: C },
) =>
  contextMenu
    .checkboxItem({ element: h.div, value: input.value })
    .attrs({ 'data-slot': 'context-menu-checkbox-item', 'data-orientation': 'vertical' })
    .class(cn(CHECKABLE_ITEM_CLASS, input.class))
    .children(
      h.span
        .class(INDICATOR_CLASS)
        .children(
          contextMenu
            .checkboxItemIndicator({ element: h.span.attr('data-state', 'checked'), value: input.value })
            ?.children(Icon(h, 'Check', Check, { class: 'size-4' })),
        ),
      input.children,
    )

// A radio group is only a `role="group"`: which item is on is the item's `checked`, and a click is `Picked({ value })`.
export const ContextMenuRadioGroup = <Msg>(h: Html.H<Msg>, contextMenu: ContextMenuParts | ContextMenuSubParts) =>
  contextMenu.radioGroup(h.div.attr('data-slot', 'context-menu-radio-group'))

export const ContextMenuRadioItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts | ContextMenuSubParts,
  input: { readonly value: string; readonly class?: string | undefined; readonly children: C },
) =>
  contextMenu
    .radioItem({ element: h.div, value: input.value })
    .attrs({ 'data-slot': 'context-menu-radio-item', 'data-orientation': 'vertical' })
    .class(cn(CHECKABLE_ITEM_CLASS, input.class))
    .children(
      h.span
        .class(INDICATOR_CLASS)
        .children(
          contextMenu
            .radioItemIndicator({ element: h.span.attr('data-state', 'checked'), value: input.value })
            ?.children(Icon(h, 'Circle', Circle, { class: 'size-2 fill-current' })),
        ),
      input.children,
    )

export const ContextMenuLabel = <Msg>(
  h: Html.H<Msg>,
  input: { readonly class?: string | undefined; readonly inset?: boolean | undefined },
) =>
  h.div
    .attrs({ 'data-slot': 'context-menu-label', 'data-inset': flag(input.inset) })
    .class(cn('text-foreground px-2 py-1.5 text-sm font-medium data-[inset]:pl-8', input.class))

export const ContextMenuSeparator = <Msg>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts | ContextMenuSubParts,
  input?: { readonly class?: string | undefined },
) =>
  contextMenu.separator(
    h.div.attr('data-slot', 'context-menu-separator').class(cn('bg-border -mx-1 my-1 h-px', input?.class)),
  )

export const ContextMenuShortcut = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.span
    .attr('data-slot', 'context-menu-shortcut')
    .class(cn('text-muted-foreground ml-auto text-xs tracking-widest', input?.class))

export const ContextMenuGroup = <Msg>(h: Html.H<Msg>) => h.div.attrs({ 'data-slot': 'context-menu-group', role: 'group' })

// Radix's Portal moved its children to <body>; the popup is already drawn in the top layer, so this returns them as they are.
export const ContextMenuPortal = <C>(children: C): C => children

export const ContextMenuSubProps = Schema.Struct({
  // The `value` of the parent's item that opens this submenu.
  parentItem: Schema.String,
  items: Schema.Array(MenuItem),
  open: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
})

const ContextMenuSubMessage = UiSchema.TaggedEnum({
  RequestedOpenContextMenuSub: {},
  RequestedCloseContextMenuSub: {},
  PickedContextMenuSubItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

// A submenu is a kit Menu drawn inside the parent's popup. Draw it as `h.div.class('contents').children(ContextMenuSubTrigger(...), ContextMenuSubContent(...))`
// inside the parent's `ContextMenuContent`: the kit's view returns one node, so the trigger item and its popup share one element.
export const ContextMenuSub = Html.component({
  name: 'UiContextMenuSub',
  props: ContextMenuSubProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: ContextMenuSubMessage,
  events: ContextMenuEvents,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenContextMenuSub: ($) => $.evolve({ open: $.props.open ?? true }).emit(ContextMenuEvents.RequestedOpen()),
    RequestedCloseContextMenuSub: ($) =>
      $.evolve({ open: $.props.open ?? false }).emit(ContextMenuEvents.RequestedClose()),
    PickedContextMenuSubItem: ($, { value, checked }) => $.emit(ContextMenuEvents.Picked({ value, checked })),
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
        RequestedOpen: () => ContextMenuSubMessage.RequestedOpenContextMenuSub(),
        RequestedClose: () => ContextMenuSubMessage.RequestedCloseContextMenuSub(),
        Picked: ({ value, checked }) => ContextMenuSubMessage.PickedContextMenuSubItem({ value, checked }),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      parts: (submenu) => submenu,
    }),
})

export type ContextMenuSubParts = Component.Headless.Parts<typeof ContextMenuSub>

// The parent's item that opens the submenu; `children` come before the chevron.
export const ContextMenuSubTrigger = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  contextMenu: ContextMenuParts | ContextMenuSubParts,
  submenu: ContextMenuSubParts,
  input: {
    readonly value: string
    readonly class?: string | undefined
    readonly inset?: boolean | undefined
    readonly children: C
  },
) =>
  contextMenu
    .item({ element: submenu.submenuTrigger(h.div), value: input.value })
    .attrs({
      'data-slot': 'context-menu-sub-trigger',
      'data-inset': flag(input.inset),
      'data-state': openState(submenu.open),
      'data-orientation': 'vertical',
    })
    .class(cn(SUB_TRIGGER_CLASS, input.class))
    .children(input.children, Icon(h, 'ChevronRight', ChevronRight, { class: 'ml-auto' }))

export const ContextMenuSubContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  submenu: ContextMenuSubParts,
  options: { readonly class?: string | undefined; readonly children: C },
) =>
  submenu.positioner(h.div.class(POSITIONER_CLASS)).children(
    submenu
      .popup(
        h.div
          .attrs({
            'data-slot': 'context-menu-sub-content',
            'data-state': openState(submenu.open),
            'data-orientation': 'vertical',
          })
          .class(cn(SUB_CONTENT_CLASS, options.class))
          .style({ outline: 'none' }),
      )
      .children(options.children),
  )

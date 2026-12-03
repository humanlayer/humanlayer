import type { View } from '@effect/ui'
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { cva, type VariantProps } from 'class-variance-authority'
import { Effect, Schema, Stream } from 'effect'
import { PanelLeft } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { isMobileStream, readIsMobileNow } from '../hooks/use-mobile.ui'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Input } from './input.ui'
import { Separator } from './separator.ui'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, type SheetParts } from './sheet.ui'
import { Skeleton } from './skeleton.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.ui'

export const SIDEBAR_COOKIE_NAME = 'sidebar_state'
export const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
export const SIDEBAR_WIDTH = '16rem'
export const SIDEBAR_WIDTH_MOBILE = '18rem'
export const SIDEBAR_WIDTH_ICON = '3rem'
export const SIDEBAR_KEYBOARD_SHORTCUT = 'b'

export const sidebarMenuButtonVariants = cva(
  "peer/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 group-has-data-[sidebar=menu-action]/menu-item:pr-8 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[state=open]:hover:bg-sidebar-accent data-[state=open]:hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        outline:
          "bg-background shadow-[0_0_0_1px_hsl(var(--sidebar-border))] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_hsl(var(--sidebar-accent))]",
      },
      size: {
        default: "h-8 text-sm",
        sm: "h-7 text-xs",
        lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

interface Decoratable<Self> {
  attrs(attributes: { readonly [name: string]: string | undefined }): Self
  class(...tokens: ReadonlyArray<string | false | null | undefined>): Self
}

type Attributes = { readonly [name: string]: string | undefined }

type ElementOf<Msg, Tag extends 'div' | 'button' | 'a', Node> = Html.Element<Msg, never, Html.EventsOf<Tag>, Node, Tag>
type DivElement<Msg> = ElementOf<Msg, 'div', HTMLDivElement>
type ButtonElement<Msg> = ElementOf<Msg, 'button', HTMLButtonElement>
type AnchorElement<Msg> = ElementOf<Msg, 'a', HTMLAnchorElement>

// ---------------------------------------------------------------------------
// The provider: SidebarProvider + useSidebar
// ---------------------------------------------------------------------------

const SidebarProviderMessage = UiSchema.TaggedEnum({
  RequestedToggleSidebar: {},
  RequestedOpenMobileSidebar: {},
  RequestedCloseMobileSidebar: {},
  ChangedIsMobile: { isMobile: Schema.Boolean },
})

export const SidebarProviderEvents = UiSchema.TaggedEnum({
  // `onOpenChange`: what the desktop sidebar's open state is asked to become.
  Toggled: { open: Schema.Boolean },
})

export const SidebarProviderProps = Schema.Struct({
  defaultOpen: Schema.optional(Schema.Boolean),
  open: Schema.optional(Schema.Boolean),
})

// This sets the cookie to keep the sidebar state.
const WriteSidebarCookie = Command.make(
  'ui/WriteSidebarCookie',
  { args: { open: Schema.Boolean } },
  ({ open }) =>
    Effect.sync(() => {
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${open}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
      return Component.noop
    }),
)

// `useSidebar()`'s value, as the parts of the provider's closure: pass `sidebar` to every helper below that reads it.
export interface SidebarParts {
  readonly state: 'expanded' | 'collapsed'
  readonly open: boolean
  readonly openMobile: boolean
  readonly isMobile: boolean
  // `toggleSidebar`: `sidebar.toggle(h.button)` makes the button's click toggle the sidebar.
  readonly toggle: View.Part<'button', []>
  // The mobile sheet the provider owns; `Sidebar` draws it when `isMobile`.
  readonly sheet: SheetParts
}

// The port of `SidebarProvider`: the state, the Ctrl/Cmd+B shortcut, the cookie and the mobile sheet's open state.
// `open` (with `Toggled`) controls the desktop state as React's `open`/`onOpenChange` did; `defaultOpen` seeds it.
// Draw it as `SidebarProvider(h, { props, onEmit: { Toggled: ({ open }) => msg }, view: (sidebar) => SidebarWrapper(h, { class }).children(...) })`.
export const SidebarProvider = Html.component({
  name: 'UiSidebarProvider',
  props: SidebarProviderProps,
  model: Schema.Struct({ open: Schema.Boolean, openMobile: Schema.Boolean, isMobile: Schema.Boolean }),
  message: SidebarProviderMessage,
  events: SidebarProviderEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? true, openMobile: false, isMobile: readIsMobileNow() }),
  update: {
    RequestedToggleSidebar: ($) => {
      if ($.model.isMobile) {
        return $.evolve({ openMobile: (openMobile) => !openMobile })
      }
      const next = !($.props.open ?? $.model.open)
      return (
        $.props.open === undefined && $.model.open !== next
          ? $.evolve({ open: next })
          : $.evolve({})
      )
        .emit(SidebarProviderEvents.Toggled({ open: next }))
        .run(WriteSidebarCookie.make({ open: next }))
    },
    RequestedOpenMobileSidebar: ($) => $.evolve({ openMobile: true }),
    RequestedCloseMobileSidebar: ($) => $.evolve({ openMobile: false }),
    ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
  },
  subscriptions: () => [
    Subscription.make(
      'is-mobile',
      isMobileStream().pipe(Stream.map((isMobile) => SidebarProviderMessage.ChangedIsMobile({ isMobile }))),
    ),
    // Adds a keyboard shortcut to toggle the sidebar.
    HtmlSubscription.onDocument(
      'keydown',
      ({ key, meta, ctrl }) =>
        key === SIDEBAR_KEYBOARD_SHORTCUT && (meta || ctrl) ? SidebarProviderMessage.RequestedToggleSidebar() : undefined,
      { preventDefault: true },
    ),
  ],
  parts: (p, model) =>
    p.child(Sheet, {
      props: { open: model.openMobile },
      onEmit: {
        RequestedOpen: () => SidebarProviderMessage.RequestedOpenMobileSidebar(),
        RequestedClose: () => SidebarProviderMessage.RequestedCloseMobileSidebar(),
      },
      parts: (sheet): SidebarParts => {
        const open = p.props.open ?? model.open
        return {
          // We add a state so that we can do data-state="expanded" or "collapsed".
          state: open ? 'expanded' : 'collapsed',
          open,
          openMobile: model.openMobile,
          isMobile: model.isMobile,
          toggle: p.part('button', (b) => b.on('click', SidebarProviderMessage.RequestedToggleSidebar())),
          sheet,
        }
      },
    }),
})

// The wrapper div the provider's closure returns; chain `.children(...)`. `style` is merged after the width variables, as React did.
export const SidebarWrapper = <Msg>(
  h: Html.H<Msg>,
  input?: { readonly class?: string | undefined; readonly style?: Html.Style | undefined },
) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-wrapper' })
    .style({ '--sidebar-width': SIDEBAR_WIDTH, '--sidebar-width-icon': SIDEBAR_WIDTH_ICON, ...input?.style })
    .class(cn('group/sidebar-wrapper has-data-[variant=inset]:bg-sidebar flex min-h-svh w-full', input?.class))

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

// `attrs` is React's `{...props}`: it lands on the element React spread it on (the plain div, or the fixed container on desktop).
export const Sidebar = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  sidebar: SidebarParts,
  input: {
    readonly side?: 'left' | 'right' | undefined
    readonly variant?: 'sidebar' | 'floating' | 'inset' | undefined
    readonly collapsible?: 'offcanvas' | 'icon' | 'none' | undefined
    readonly class?: string | undefined
    readonly attrs?: Attributes | undefined
    readonly children: C
  },
) => {
  const side = input.side ?? 'left'
  const variant = input.variant ?? 'sidebar'
  const collapsible = input.collapsible ?? 'offcanvas'

  if (collapsible === 'none') {
    return h.div
      .attrs({ 'data-slot': 'sidebar', ...input.attrs })
      .class(cn('bg-sidebar text-sidebar-foreground flex h-full w-(--sidebar-width) flex-col', input.class))
      .children(input.children)
  }

  if (sidebar.isMobile) {
    return SheetContent(h, sidebar.sheet, {
      attrs: { 'data-sidebar': 'sidebar', 'data-slot': 'sidebar', 'data-mobile': 'true' },
      class: 'bg-sidebar text-sidebar-foreground w-(--sidebar-width) p-0 [&>button]:hidden',
      style: { '--sidebar-width': SIDEBAR_WIDTH_MOBILE },
      side,
      children: [
        SheetHeader(h, { class: 'sr-only' }).children(
          SheetTitle(h, sidebar.sheet).children('Sidebar'),
          SheetDescription(h, sidebar.sheet).children('Displays the mobile sidebar.'),
        ),
        h.div.class('flex h-full w-full flex-col').children(input.children),
      ],
    })
  }

  return h.div
    .class('group peer text-sidebar-foreground hidden md:block')
    .attrs({
      'data-state': sidebar.state,
      'data-collapsible': sidebar.state === 'collapsed' ? collapsible : '',
      'data-variant': variant,
      'data-side': side,
      'data-slot': 'sidebar',
    })
    .children(
      // This is what handles the sidebar gap on desktop
      h.div.attrs({ 'data-slot': 'sidebar-gap' }).class(
        cn(
          'relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear',
          'group-data-[collapsible=offcanvas]:w-0',
          'group-data-[side=right]:rotate-180',
          variant === 'floating' || variant === 'inset'
            ? 'group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]'
            : 'group-data-[collapsible=icon]:w-(--sidebar-width-icon)',
        ),
      ),
      h.div
        .attrs({ 'data-slot': 'sidebar-container', ...input.attrs })
        .class(
          cn(
            'fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear md:flex',
            side === 'left'
              ? 'left-0 group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)]'
              : 'right-0 group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)]',
            // Adjust the padding for floating and inset variants.
            variant === 'floating' || variant === 'inset'
              ? 'p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]'
              : 'group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l',
            input.class,
          ),
        )
        .children(
          h.div
            .attrs({ 'data-sidebar': 'sidebar', 'data-slot': 'sidebar-inner' })
            .class(
              'bg-sidebar group-data-[variant=floating]:border-sidebar-border flex h-full w-full flex-col group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:border group-data-[variant=floating]:shadow-sm',
            )
            .children(input.children),
        ),
    )
}

// A click handler the caller chains on the result replaces the toggle, where React ran `onClick` first and then the toggle.
export const SidebarTrigger = <Msg>(h: Html.H<Msg>, sidebar: SidebarParts, input?: { readonly class?: string | undefined }) =>
  sidebar
    .toggle(
      Button(h, { variant: 'ghost', size: 'icon', class: cn('size-7', input?.class) }).attrs({
        'data-sidebar': 'trigger',
        'data-slot': 'sidebar-trigger',
      }),
    )
    .children(Icon(h, 'PanelLeft', PanelLeft), h.span.class('sr-only').children('Toggle Sidebar'))

export const SidebarRail = <Msg>(h: Html.H<Msg>, sidebar: SidebarParts, input?: { readonly class?: string | undefined }) =>
  sidebar
    .toggle(
      h.button
        .attrs({
          'data-sidebar': 'rail',
          'data-slot': 'sidebar-rail',
          'aria-label': 'Toggle Sidebar',
          tabindex: '-1',
          title: 'Toggle Sidebar',
        })
        .class(
          cn(
            'hover:after:bg-sidebar-border absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-transform ease-linear group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:transition-colors sm:flex',
            'in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize',
            '[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize',
            'hover:group-data-[collapsible=offcanvas]:bg-sidebar group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full',
            '[[data-side=left][data-collapsible=offcanvas]_&]:-right-2',
            '[[data-side=right][data-collapsible=offcanvas]_&]:-left-2',
            input?.class,
          ),
        ),
    )

export const SidebarInset = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.main
    .attrs({ 'data-slot': 'sidebar-inset' })
    .class(
      cn(
        'bg-background relative flex w-full flex-1 flex-col',
        'md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow-sm md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2',
        input?.class,
      ),
    )

export const SidebarInput = <Msg>(
  h: Html.H<Msg>,
  input?: { readonly type?: string | undefined; readonly class?: string | undefined },
) =>
  Input(h, { type: input?.type, class: cn('bg-background h-8 w-full shadow-none', input?.class) }).attrs({
    'data-slot': 'sidebar-input',
    'data-sidebar': 'input',
  })

export const SidebarHeader = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-header', 'data-sidebar': 'header' })
    .class(cn('flex flex-col gap-2 p-2', input?.class))

export const SidebarFooter = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-footer', 'data-sidebar': 'footer' })
    .class(cn('flex flex-col gap-2 p-2', input?.class))

export const SidebarSeparator = <Msg>(
  h: Html.H<Msg>,
  input?: {
    readonly orientation?: 'horizontal' | 'vertical' | undefined
    readonly decorative?: boolean | undefined
    readonly class?: string | undefined
  },
) =>
  Separator(h, {
    orientation: input?.orientation,
    decorative: input?.decorative,
    class: cn('bg-sidebar-border mx-2 w-auto', input?.class),
  }).attrs({ 'data-slot': 'sidebar-separator', 'data-sidebar': 'separator' })

export const SidebarContent = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-content', 'data-sidebar': 'content' })
    .class(
      cn(
        'flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden',
        input?.class,
      ),
    )

export const SidebarGroup = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-group', 'data-sidebar': 'group' })
    .class(cn('relative flex w-full min-w-0 flex-col p-2', input?.class))

type GroupLabelInput = { readonly class?: string | undefined }

const decorateGroupLabel = <El extends Decoratable<El>>(element: El, input: GroupLabelInput): El =>
  element
    .attrs({ 'data-slot': 'sidebar-group-label', 'data-sidebar': 'group-label' })
    .class(
      cn(
        'text-sidebar-foreground/70 ring-sidebar-ring flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium outline-hidden transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0',
        'group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0',
        input.class,
      ),
    )

// `element` is the Slot child of `asChild`: any element builder; it is returned decorated.
export function SidebarGroupLabel<Msg>(h: Html.H<Msg>, input?: GroupLabelInput): DivElement<Msg>
export function SidebarGroupLabel<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: GroupLabelInput & { readonly element: El },
): El
export function SidebarGroupLabel<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: GroupLabelInput & { readonly element?: El | undefined } = {},
) {
  const div: DivElement<Msg> = h.div
  return input.element === undefined ? decorateGroupLabel(div, input) : decorateGroupLabel(input.element, input)
}

type GroupActionInput = { readonly class?: string | undefined }

const decorateGroupAction = <El extends Decoratable<El>>(element: El, input: GroupActionInput): El =>
  element
    .attrs({ 'data-slot': 'sidebar-group-action', 'data-sidebar': 'group-action' })
    .class(
      cn(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center rounded-md p-0 outline-hidden transition-transform focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0',
        // Increases the hit area of the button on mobile.
        'after:absolute after:-inset-2 md:after:hidden',
        'group-data-[collapsible=icon]:hidden',
        input.class,
      ),
    )

export function SidebarGroupAction<Msg>(h: Html.H<Msg>, input?: GroupActionInput): ButtonElement<Msg>
export function SidebarGroupAction<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: GroupActionInput & { readonly element: El },
): El
export function SidebarGroupAction<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: GroupActionInput & { readonly element?: El | undefined } = {},
) {
  const button: ButtonElement<Msg> = h.button
  return input.element === undefined ? decorateGroupAction(button, input) : decorateGroupAction(input.element, input)
}

export const SidebarGroupContent = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.attrs({ 'data-slot': 'sidebar-group-content', 'data-sidebar': 'group-content' }).class(cn('w-full text-sm', input?.class))

export const SidebarMenu = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.ul
    .attrs({ 'data-slot': 'sidebar-menu', 'data-sidebar': 'menu' })
    .class(cn('flex w-full min-w-0 flex-col gap-1', input?.class))

export const SidebarMenuItem = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.li
    .attrs({ 'data-slot': 'sidebar-menu-item', 'data-sidebar': 'menu-item' })
    .class(cn('group/menu-item relative', input?.class))

// ---------------------------------------------------------------------------
// SidebarMenuButton
// ---------------------------------------------------------------------------

type MenuButtonInput = VariantProps<typeof sidebarMenuButtonVariants> & {
  readonly isActive?: boolean | undefined
  readonly class?: string | undefined
}

const decorateMenuButton = <El extends Decoratable<El>>(element: El, input: MenuButtonInput): El =>
  element
    .attrs({
      'data-slot': 'sidebar-menu-button',
      'data-sidebar': 'menu-button',
      'data-size': input.size ?? 'default',
      'data-active': String(input.isActive ?? false),
    })
    .class(cn(sidebarMenuButtonVariants({ variant: input.variant, size: input.size }), input.class))

// Without a tooltip: the button (or, with `element`, the Slot child decorated). With one, use SidebarMenuButtonWithTooltip.
export function SidebarMenuButton<Msg>(h: Html.H<Msg>, input?: MenuButtonInput): ButtonElement<Msg>
export function SidebarMenuButton<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuButtonInput & { readonly element: El },
): El
export function SidebarMenuButton<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuButtonInput & { readonly element?: El | undefined } = {},
) {
  const button: ButtonElement<Msg> = h.button
  return input.element === undefined ? decorateMenuButton(button, input) : decorateMenuButton(input.element, input)
}

export interface SidebarTooltipOptions<Msg, T extends View.Children<Msg>> {
  readonly children: T
  readonly class?: string | undefined
  readonly side?: 'top' | 'right' | 'bottom' | 'left' | undefined
  readonly align?: 'start' | 'center' | 'end' | undefined
  readonly sideOffset?: number | undefined
  // Overrides the default `state !== 'collapsed' || isMobile`.
  readonly hidden?: boolean | undefined
}

// `<SidebarMenuButton tooltip=...>`: the tooltip owner around the button. `element` is the Slot child of `asChild` (a link, say); without it the button is a `<button>`.
// `children` are the button's, with the tooltip popup drawn as the last one. The tooltip shows only while the sidebar is collapsed on desktop (`hidden` is set on its popup otherwise).
// Give each one in a list a `key`. As in React, where the button element is the Slot child, the button's own data-slot and data-size win over the tooltip trigger's (data-state stays the tooltip's).
export const SidebarMenuButtonWithTooltip = <
  Msg,
  El extends Decoratable<El> & View.PartTarget<'button' | 'a'>,
  C extends View.Children<Msg>,
  T extends View.Children<Msg>,
>(
  h: Html.H<Msg>,
  sidebar: SidebarParts,
  input: MenuButtonInput & {
    readonly key?: string | undefined
    readonly element?: El | undefined
    readonly tooltip: string | SidebarTooltipOptions<Msg, T>
    readonly children: C
  },
) => {
  const tooltip: SidebarTooltipOptions<Msg, ReadonlyArray<string> | T> =
    typeof input.tooltip === 'string' ? { children: [input.tooltip] } : input.tooltip
  const draw = <B extends Decoratable<B> & View.PartTarget<'button' | 'a'>>(element: B) =>
    Tooltip(h, {
      key: input.key,
      props: {
        delayDuration: 0,
        side: tooltip.side ?? 'right',
        align: tooltip.align ?? 'center',
        sideOffset: tooltip.sideOffset,
      },
      view: (tooltipParts) =>
        decorateMenuButton(TooltipTrigger(tooltipParts, element), input).children(
          input.children,
          TooltipContent(h, tooltipParts, { class: tooltip.class, children: tooltip.children }).attrs({
            hidden: (tooltip.hidden ?? (sidebar.state !== 'collapsed' || sidebar.isMobile)) ? '' : undefined,
          }),
        ),
    })
  const button: ButtonElement<Msg> = h.button
  return input.element === undefined ? draw(button) : draw(input.element)
}

type MenuActionInput = { readonly class?: string | undefined; readonly showOnHover?: boolean | undefined }

const decorateMenuAction = <El extends Decoratable<El>>(element: El, input: MenuActionInput): El =>
  element
    .attrs({ 'data-slot': 'sidebar-menu-action', 'data-sidebar': 'menu-action' })
    .class(
      cn(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground peer-hover/menu-button:text-sidebar-accent-foreground absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-md p-0 outline-hidden transition-transform focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0',
        // Increases the hit area of the button on mobile.
        'after:absolute after:-inset-2 md:after:hidden',
        'peer-data-[size=sm]/menu-button:top-1',
        'peer-data-[size=default]/menu-button:top-1.5',
        'peer-data-[size=lg]/menu-button:top-2.5',
        'group-data-[collapsible=icon]:hidden',
        input.showOnHover === true &&
          'peer-data-[active=true]/menu-button:text-sidebar-accent-foreground group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-[state=open]:opacity-100 md:opacity-0',
        input.class,
      ),
    )

export function SidebarMenuAction<Msg>(h: Html.H<Msg>, input?: MenuActionInput): ButtonElement<Msg>
export function SidebarMenuAction<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuActionInput & { readonly element: El },
): El
export function SidebarMenuAction<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuActionInput & { readonly element?: El | undefined } = {},
) {
  const button: ButtonElement<Msg> = h.button
  return input.element === undefined ? decorateMenuAction(button, input) : decorateMenuAction(input.element, input)
}

export const SidebarMenuBadge = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'sidebar-menu-badge', 'data-sidebar': 'menu-badge' })
    .class(
      cn(
        'text-sidebar-foreground pointer-events-none absolute right-1 flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums select-none',
        'peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[active=true]/menu-button:text-sidebar-accent-foreground',
        'peer-data-[size=sm]/menu-button:top-1',
        'peer-data-[size=default]/menu-button:top-1.5',
        'peer-data-[size=lg]/menu-button:top-2.5',
        'group-data-[collapsible=icon]:hidden',
        input?.class,
      ),
    )

// Random width between 50 to 90%, drawn once when the skeleton mounts (React's `useMemo` with no deps).
export const SidebarMenuSkeleton = Html.component({
  name: 'UiSidebarMenuSkeleton',
  props: Schema.Struct({
    className: Schema.optional(Schema.String),
    showIcon: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ width: Schema.String }),
  message: Schema.Never,
}).make({
  init: () => ({ width: `${Math.floor(Math.random() * 40) + 50}%` }),
  update: ($) => $.model,
  view: (h, model) =>
    h.div
      .attrs({ 'data-slot': 'sidebar-menu-skeleton', 'data-sidebar': 'menu-skeleton' })
      .class(cn('flex h-8 items-center gap-2 rounded-md px-2', h.props.className))
      .children(
        h.props.showIcon === true &&
          Skeleton(h, { class: 'size-4 rounded-md' }).attrs({ 'data-sidebar': 'menu-skeleton-icon' }),
        Skeleton(h, { class: 'h-4 max-w-(--skeleton-width) flex-1' })
          .attrs({ 'data-sidebar': 'menu-skeleton-text' })
          .style({ '--skeleton-width': model.width }),
      ),
})

export const SidebarMenuSub = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.ul
    .attrs({ 'data-slot': 'sidebar-menu-sub', 'data-sidebar': 'menu-sub' })
    .class(
      cn(
        'border-sidebar-border mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l px-2.5 py-0.5',
        'group-data-[collapsible=icon]:hidden',
        input?.class,
      ),
    )

export const SidebarMenuSubItem = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.li
    .attrs({ 'data-slot': 'sidebar-menu-sub-item', 'data-sidebar': 'menu-sub-item' })
    .class(cn('group/menu-sub-item relative', input?.class))

type MenuSubButtonInput = {
  readonly size?: 'sm' | 'md' | undefined
  readonly isActive?: boolean | undefined
  readonly class?: string | undefined
}

const decorateMenuSubButton = <El extends Decoratable<El>>(element: El, input: MenuSubButtonInput): El => {
  const size = input.size ?? 'md'
  return element
    .attrs({
      'data-slot': 'sidebar-menu-sub-button',
      'data-sidebar': 'menu-sub-button',
      'data-size': size,
      'data-active': String(input.isActive ?? false),
    })
    .class(
      cn(
        'text-sidebar-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground [&>svg]:text-sidebar-accent-foreground flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 outline-hidden focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0',
        'data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground',
        size === 'sm' && 'text-xs',
        size === 'md' && 'text-sm',
        'group-data-[collapsible=icon]:hidden',
        input.class,
      ),
    )
}

export function SidebarMenuSubButton<Msg>(h: Html.H<Msg>, input?: MenuSubButtonInput): AnchorElement<Msg>
export function SidebarMenuSubButton<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuSubButtonInput & { readonly element: El },
): El
export function SidebarMenuSubButton<Msg, El extends Decoratable<El>>(
  h: Html.H<Msg>,
  input: MenuSubButtonInput & { readonly element?: El | undefined } = {},
) {
  const anchor: AnchorElement<Msg> = h.a
  return input.element === undefined ? decorateMenuSubButton(anchor, input) : decorateMenuSubButton(input.element, input)
}

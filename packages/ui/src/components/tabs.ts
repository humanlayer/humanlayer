import { UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Tabs as KitTabs } from '@effect/ui-kit/Tabs'
import { Schema } from 'effect'

import { cn } from '../lib/utils'

export type TabsVariant = 'boxed' | 'underline'

export const tabsListVariants: Record<TabsVariant, string> = {
  boxed:
    'bg-muted text-muted-foreground inline-flex h-9 w-fit items-center justify-center rounded-lg p-[3px]',
  // Transparent, no box or padding, full row height with items stretched so each
  // trigger's active underline can sit flush with the row's bottom hairline.
  underline:
    'text-muted-foreground inline-flex h-full w-fit items-stretch justify-start gap-1 bg-transparent',
}

export const tabsTriggerBase =
  "uppercase tracking-wider focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring inline-flex items-center justify-center gap-1.5 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

export const tabsTriggerVariants: Record<TabsVariant, string> = {
  boxed:
    'border data-[state=active]:bg-background dark:data-[state=active]:text-foreground dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-foreground dark:text-muted-foreground h-[calc(100%-1px)] flex-1 rounded-md border-transparent px-2 py-1 data-[state=active]:shadow-sm',
  // No box: full height with a 2px bottom accent bar on the active tab that lands
  // on the row's bottom hairline (VS Code / Linear style). Muted when inactive,
  // foreground on hover/active.
  underline:
    'h-full rounded-none border-b-2 border-transparent px-3 text-muted-foreground hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground',
}


const TabsMessage = UiSchema.TaggedEnum({
  SelectedTabInTabs: { value: Schema.String },
})

export const TabsEvents = UiSchema.TaggedEnum({
  Selected: { value: Schema.String },
})

export const TabsProps = Schema.Struct({
  value: Schema.optional(Schema.String),
  defaultValue: Schema.optional(Schema.String),
  // Radix's `activationMode`: 'automatic' (the default) activates a tab when it takes focus.
  activationMode: Schema.optional(Schema.Literals(['automatic', 'manual'])),
  orientation: Schema.optional(Schema.Literals(['horizontal', 'vertical'])),
  // React carried this on `<TabsList variant>` through a context; here it is set once on the owner.
  variant: Schema.optional(Schema.Literals(['boxed', 'underline'])),
  // The kit needs every tab up front, in the order the list shows them: one entry per `TabsTrigger`.
  // `keepMounted` is Radix's `forceMount` on that tab's content: the panel stays drawn (and `hidden`) while the tab is not active.
  tabs: Schema.Array(
    Schema.Struct({
      value: Schema.String,
      disabled: Schema.optional(Schema.Boolean),
      keepMounted: Schema.optional(Schema.Boolean),
    }),
  ),
})

// Radix's Tabs keeps its own value when `value` is not given; the kit's is controlled. This owner holds it.
// `Selected` always reports the request (Radix's `onValueChange`); with `value` given the caller decides.
// Call: `Tabs(h, { props: { value, tabs: [{ value: 'a' }, { value: 'b' }], variant: 'underline' }, onEmit: { Selected: ({ value }) => ... }, view: (tabs) => TabsRoot(h, tabs).children(TabsList(h, tabs).children(TabsTrigger(h, tabs, { value: 'a' }).children('A'), ...), TabsContent(h, tabs, { value: 'a' })?.children(...)) })`.
export const Tabs = Html.component({
  name: 'UiTabs',
  props: TabsProps,
  model: Schema.Struct({ value: Schema.NullOr(Schema.String) }),
  message: TabsMessage,
  events: TabsEvents,
}).make({
  init: ({ props }) => ({ value: props.defaultValue ?? null }),
  update: {
    SelectedTabInTabs: ($, { value }) =>
      $.props.value === undefined
        ? $.evolve({ value }).emit(TabsEvents.Selected({ value }))
        : $.emit(TabsEvents.Selected({ value })),
  },
  parts: (p, model) =>
    p.child(KitTabs, {
      props: {
        value: p.props.value ?? model.value,
        tabs: p.props.tabs,
        orientation: p.props.orientation,
        activateOnFocus: p.props.activationMode !== 'manual',
      },
      onEmit: {
        Selected: ({ value }) => TabsMessage.SelectedTabInTabs({ value }),
      },
      parts: (tabs) => ({ ...tabs, variant: p.props.variant ?? 'boxed', entries: p.props.tabs }),
    }),
})

export interface TabsParts {
  readonly value: string | null
  readonly variant: TabsVariant
  readonly entries: ReadonlyArray<{ readonly value: string; readonly disabled?: boolean | undefined }>
  readonly root: View.Part<string, []>
  readonly list: View.Part<string, []>
  readonly tab: <B extends View.PartTarget<'button' | 'a'> & { readonly key: (key: string) => View.PartTarget<'button' | 'a'> }>(input: {
    readonly element: B
    readonly value: string
  }) => ReturnType<B['attr']>
  readonly panel: <B extends View.PartTarget<string> & { readonly key: (key: string) => View.PartTarget<string> }>(input: {
    readonly element: B
    readonly value: string
  }) => ReturnType<B['attr']> | undefined
}

// The root `<div>` (Radix `Tabs`).
export const TabsRoot = <Msg>(h: Html.H<Msg>, tabs: TabsParts, input?: { readonly class?: string | undefined }) =>
  tabs.root(h.div).attrs({ 'data-slot': 'tabs' }).class(cn('flex flex-col gap-2', input?.class))

// The tab list (Radix `TabsList`); the variant defaults to the owner's.
export const TabsList = <Msg>(
  h: Html.H<Msg>,
  tabs: TabsParts,
  input?: { readonly class?: string | undefined; readonly variant?: TabsVariant | undefined },
) => {
  const variant = input?.variant ?? tabs.variant
  return tabs
    .list(h.div)
    .attrs({ 'data-slot': 'tabs-list', 'data-variant': variant })
    .class(cn(tabsListVariants[variant], input?.class))
}

// A tab button (Radix `TabsTrigger`); the variant defaults to the owner's.
export const TabsTrigger = <Msg>(
  h: Html.H<Msg>,
  tabs: TabsParts,
  input: { readonly value: string; readonly class?: string | undefined; readonly variant?: TabsVariant | undefined},
) => {
  const variant = input.variant ?? tabs.variant
  const trigger = tabs
    .tab({ element: h.button, value: input.value })
    .attrs({
      'data-slot': 'tabs-trigger',
      'data-variant': variant,
      'data-state': tabs.value === input.value ? 'active' : 'inactive',
    })
    .class(cn(tabsTriggerBase, tabsTriggerVariants[variant], input.class))
  // Radix puts the native `disabled` on the button; the `disabled:` classes key on it.
  return tabs.entries.some((entry) => entry.value === input.value && entry.disabled === true) ? trigger.disabled(true) : trigger
}

// A tab panel, or `undefined` while its tab is not active (Radix unmounts it): `TabsContent(h, tabs, { value })?.children(...)`.
export const TabsContent = <Msg>(
  h: Html.H<Msg>,
  tabs: TabsParts,
  input: { readonly value: string; readonly class?: string | undefined },
) =>
  // Radix draws a panel whose tab is not listed (a hidden tab, or none); the kit refuses one, so it is a plain panel here.
  (tabs.entries.some((entry) => entry.value === input.value)
    ? tabs.panel({ element: h.div, value: input.value })
    : tabs.value === input.value
      ? h.div.attrs({ role: 'tabpanel' })
      : undefined
  )
    ?.attrs({ 'data-slot': 'tabs-content', 'data-state': tabs.value === input.value ? 'active' : 'inactive' })
    .class(cn('flex-1 outline-none', input.class))

import { Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { cva, type VariantProps } from 'class-variance-authority'
import { Effect, Stream } from 'effect'

import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Input } from './input.ui'
import { Textarea } from './textarea.ui'

export const inputGroupAddonVariants = cva(
  "text-muted-foreground flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium select-none [&>svg:not([class*='size-'])]:size-4 [&>kbd]:rounded-[calc(var(--radius)-5px)] group-data-[disabled=true]/input-group:opacity-50",
  {
    variants: {
      align: {
        "inline-start":
          "order-first pl-3 has-[>button]:ml-[-0.45rem] has-[>kbd]:ml-[-0.35rem]",
        "inline-end":
          "order-last pr-3 has-[>button]:mr-[-0.45rem] has-[>kbd]:mr-[-0.35rem]",
        "block-start":
          "order-first w-full justify-start px-3 pt-3 [.border-b]:pb-3 group-has-[>input]/input-group:pt-2.5",
        "block-end":
          "order-last w-full justify-start px-3 pb-3 [.border-t]:pt-3 group-has-[>input]/input-group:pb-2.5",
      },
    },
    defaultVariants: {
      align: "inline-start",
    },
  }
)

export const inputGroupButtonVariants = cva(
  "text-sm shadow-none flex gap-2 items-center",
  {
    variants: {
      size: {
        xs: "h-6 gap-1 px-2 rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-3.5 has-[>svg]:px-2",
        sm: "h-8 px-2.5 gap-1.5 rounded-md has-[>svg]:px-2.5",
        "icon-xs":
          "size-6 rounded-[calc(var(--radius)-5px)] p-0 has-[>svg]:p-0",
        "icon-sm": "size-8 p-0 has-[>svg]:p-0",
      },
    },
    defaultVariants: {
      size: "xs",
    },
  }
)


interface InputGroupInput {
  readonly class?: string | undefined
}

export const InputGroup = <Msg>(h: Html.H<Msg>, input?: InputGroupInput) =>
  h.div
    .attrs({ 'data-slot': 'input-group', role: 'group' })
    .class(
      cn(
        'group/input-group border-input dark:bg-input/30 relative flex w-full items-center rounded-md border shadow-xs transition-[color,box-shadow] outline-none',
        'h-9 min-w-0 has-[>textarea]:h-auto',

        // Variants based on alignment.
        'has-[>[data-align=inline-start]]:[&>input]:pl-2',
        'has-[>[data-align=inline-end]]:[&>input]:pr-2',
        'has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-start]]:[&>input]:pb-3',
        'has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-end]]:[&>input]:pt-3',

        // Focus state.
        'has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[data-slot=input-group-control]:focus-visible]:ring-[3px]',

        // Error state.
        'has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[[data-slot][aria-invalid=true]]:border-destructive dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40',

        input?.class,
      ),
    )

// React's onClick on the addon: a press outside a button focuses the group's input. The kit gives handlers no target, so a mount does it on the node.
const FocusGroupInputOnPress = Mount.makeStream('FocusGroupInputOnPress', {}, (node: HTMLElement) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      const onClick = (event: MouseEvent) => {
        if (event.target instanceof Element && event.target.closest('button')) {
          return
        }
        node.parentElement?.querySelector('input')?.focus()
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener('click', onClick)),
        () => Effect.sync(() => node.removeEventListener('click', onClick)),
      )
    }),
  ),
)

// The addon takes the element's one mount; do not add another `.onMount` to it.
export const InputGroupAddon = <Msg>(
  h: Html.H<Msg>,
  input?: InputGroupInput & VariantProps<typeof inputGroupAddonVariants>,
) => {
  const align = input?.align ?? 'inline-start'
  return h.div
    .attrs({ role: 'group', 'data-slot': 'input-group-addon', 'data-align': align })
    .class(cn(inputGroupAddonVariants({ align }), input?.class))
    .onMount(FocusGroupInputOnPress())
}

type ButtonInput = NonNullable<Parameters<typeof Button>[1]>

export const InputGroupButton = <Msg>(
  h: Html.H<Msg>,
  input?: InputGroupInput &
    VariantProps<typeof inputGroupButtonVariants> & {
      readonly type?: ButtonInput['type']
      readonly variant?: ButtonInput['variant']
    },
) => {
  const size = input?.size ?? 'xs'
  return Button(h, {
    type: input?.type ?? 'button',
    variant: input?.variant ?? 'ghost',
    class: cn(inputGroupButtonVariants({ size }), input?.class),
  }).attrs({ 'data-size': size })
}

export const InputGroupText = <Msg>(h: Html.H<Msg>, input?: InputGroupInput) =>
  h.span.class(
    cn(
      "text-muted-foreground flex items-center gap-2 text-sm [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
      input?.class,
    ),
  )

export const InputGroupInput = <Msg>(
  h: Html.H<Msg>,
  input?: InputGroupInput & { readonly type?: string | undefined },
) =>
  Input(h, {
    type: input?.type,
    class: cn('flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent', input?.class),
  }).attrs({ 'data-slot': 'input-group-control' })

export const InputGroupTextarea = <Msg>(h: Html.H<Msg>, input?: InputGroupInput) =>
  Textarea(h, {
    class: cn(
      'flex-1 resize-none rounded-none border-0 bg-transparent py-3 shadow-none focus-visible:ring-0 dark:bg-transparent',
      input?.class,
    ),
  }).attrs({ 'data-slot': 'input-group-control' })

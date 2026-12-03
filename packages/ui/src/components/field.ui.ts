import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { Label } from './label.ui'
import { Separator } from './separator.ui'

export const fieldVariants = cva(
  'group/field flex w-full gap-3 data-[invalid=true]:text-destructive',
  {
    variants: {
      orientation: {
        vertical: ['flex-col [&>*]:w-full [&>.sr-only]:w-auto'],
        horizontal: [
          'flex-row items-center',
          '[&>[data-slot=field-label]]:flex-auto',
          'has-[>[data-slot=field-content]]:items-start has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
        ],
        responsive: [
          'flex-col [&>*]:w-full [&>.sr-only]:w-auto @md/field-group:flex-row @md/field-group:items-center @md/field-group:[&>*]:w-auto',
          '@md/field-group:[&>[data-slot=field-label]]:flex-auto',
          '@md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px',
        ],
      },
    },
    defaultVariants: {
      orientation: 'vertical',
    },
  }
)

interface FieldInput {
  readonly class?: string | undefined
}

export const FieldSet = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  h.fieldset
    .attrs({ 'data-slot': 'field-set' })
    .class(
      cn(
        'flex flex-col gap-6',
        'has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3',
        input?.class,
      ),
    )

export const FieldLegend = <Msg>(
  h: Html.H<Msg>,
  input?: FieldInput & { readonly variant?: 'legend' | 'label' | undefined },
) => {
  const variant = input?.variant ?? 'legend'
  return h.legend
    .attrs({ 'data-slot': 'field-legend', 'data-variant': variant })
    .class(cn('mb-3 font-medium', 'data-[variant=legend]:text-base', 'data-[variant=label]:text-sm', input?.class))
}

export const FieldGroup = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  h.div
    .attrs({ 'data-slot': 'field-group' })
    .class(
      cn(
        'group/field-group @container/field-group flex w-full flex-col gap-7 data-[slot=checkbox-group]:gap-3 [&>[data-slot=field-group]]:gap-4',
        input?.class,
      ),
    )

export const Field = <Msg>(h: Html.H<Msg>, input?: FieldInput & VariantProps<typeof fieldVariants>) => {
  const orientation = input?.orientation ?? 'vertical'
  return h.div
    .attrs({ role: 'group', 'data-slot': 'field', 'data-orientation': orientation })
    .class(cn(fieldVariants({ orientation }), input?.class))
}

export const FieldContent = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  h.div
    .attrs({ 'data-slot': 'field-content' })
    .class(cn('group/field-content flex flex-1 flex-col gap-1.5 leading-snug', input?.class))

// A `<label>`: chain `.attr('for', id)` for `htmlFor`.
export const FieldLabel = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  Label(h, {
    class: cn(
      'group/field-label peer/field-label flex w-fit gap-2 leading-snug group-data-[disabled=true]/field:opacity-50',
      'has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col has-[>[data-slot=field]]:rounded-md has-[>[data-slot=field]]:border [&>*]:data-[slot=field]:p-4',
      'has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:border-primary dark:has-data-[state=checked]:bg-primary/10',
      input?.class,
    ),
  }).attrs({ 'data-slot': 'field-label' })

export const FieldTitle = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  h.div
    .attrs({ 'data-slot': 'field-label' })
    .class(
      cn(
        'flex w-fit items-center gap-2 text-sm leading-snug font-medium group-data-[disabled=true]/field:opacity-50',
        input?.class,
      ),
    )

export const FieldDescription = <Msg>(h: Html.H<Msg>, input?: FieldInput) =>
  h.p
    .attrs({ 'data-slot': 'field-description' })
    .class(
      cn(
        'text-muted-foreground text-sm leading-normal font-normal group-has-[[data-orientation=horizontal]]/field:text-balance',
        'last:mt-0 nth-last-2:-mt-1 [[data-variant=legend]+&]:-mt-1.5',
        '[&>a:hover]:text-primary [&>a]:underline [&>a]:underline-offset-4',
        input?.class,
      ),
    )

// `children` is the label drawn in the middle of the rule; without it the separator is the rule alone.
export const FieldSeparator = <Msg, C extends View.Children<Msg> = readonly []>(
  h: Html.H<Msg>,
  input?: FieldInput & { readonly children?: C | undefined },
) => {
  const children = input?.children
  const hasContent = children !== undefined && children.length > 0
  return h.div
    .attrs({ 'data-slot': 'field-separator', 'data-content': String(hasContent) })
    .class(cn('relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2', input?.class))
    .children(
      Separator(h, { class: 'absolute inset-0 top-1/2' }),
      hasContent &&
        h.span
          .attrs({ 'data-slot': 'field-separator-content' })
          .class('bg-background text-muted-foreground relative mx-auto block w-fit px-2')
          .children(children),
    )
}

const uniqueMessages = (errors: ReadonlyArray<{ readonly message?: string | undefined } | undefined>) => [
  ...new Map(errors.map((error) => [error?.message, error])).values(),
]

// Draws nothing (`undefined`) when there is neither `children` nor an error message.
export const FieldError = <Msg, C extends View.Children<Msg> = readonly []>(
  h: Html.H<Msg>,
  input?: FieldInput & {
    readonly errors?: ReadonlyArray<{ readonly message?: string | undefined } | undefined> | undefined
    readonly children?: C | undefined
  },
) => {
  const frame = () =>
    h.div.attrs({ role: 'alert', 'data-slot': 'field-error' }).class(cn('text-destructive text-sm font-normal', input?.class))
  const children = input?.children
  if (children !== undefined && children.length > 0) {
    return frame().children(children)
  }
  const errors = input?.errors
  if (errors === undefined || errors.length === 0) {
    return undefined
  }
  const unique = uniqueMessages(errors)
  if (unique.length === 1) {
    const message = unique[0]?.message
    return message ? frame().children(message) : undefined
  }
  return frame().children(
    h.ul.class('ml-4 flex list-disc flex-col gap-1').children(
      unique.map((error, index) => (error?.message ? h.li.key(String(index)).children(error.message) : undefined)),
    ),
  )
}

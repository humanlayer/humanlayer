import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

interface TableInput {
  readonly class?: string | undefined
}

// The caller's chain and children land on the `<table>`, inside the scroll container.
export const Table = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.table
    .attrs({ 'data-slot': 'table' })
    .class(cn('w-full caption-bottom text-sm font-mono bg-background text-foreground', input?.class))
    .forward((table) =>
      h.div.attrs({ 'data-slot': 'table-container' }).class('relative w-full overflow-x-auto').children(table),
    )

export const TableHeader = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.thead
    .attrs({ 'data-slot': 'table-header' })
    .class(cn('[&_tr]:border-b [&_tr:hover]:bg-transparent', input?.class))

export const TableBody = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.tbody.attrs({ 'data-slot': 'table-body' }).class(cn('[&_tr:last-child]:border-0', input?.class))

export const TableFooter = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.tfoot
    .attrs({ 'data-slot': 'table-footer' })
    .class(cn('bg-muted/50 border-t font-medium [&>tr]:last:border-b-0', input?.class))

export const TableRow = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.tr
    .attrs({ 'data-slot': 'table-row' })
    .class(cn('data-[state=selected]:bg-accent/20 border-b border-border transition-colors', input?.class))

export const TableHead = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.th
    .attrs({ 'data-slot': 'table-head' })
    .class(
      cn(
        'text-accent py-1 px-2 text-left align-middle font-medium font-mono uppercase tracking-wider whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]',
        input?.class,
      ),
    )

export const TableCell = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.td
    .attrs({ 'data-slot': 'table-cell' })
    .class(
      cn(
        'p-2 align-middle font-mono whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]',
        input?.class,
      ),
    )

export const TableCaption = <Msg>(h: Html.H<Msg>, input?: TableInput) =>
  h.caption.attrs({ 'data-slot': 'table-caption' }).class(cn('text-muted-foreground mt-4 text-sm font-mono', input?.class))

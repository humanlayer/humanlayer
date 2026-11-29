import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import {
  type ColumnDef,
  type ColumnFiltersState,
  createTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type OnChangeFn,
  type SortingState,
} from '@tanstack/react-table'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/table.ui'

const DEFAULT_SORTING: SortingState = []
const DEFAULT_COLUMN_FILTERS: ColumnFiltersState = []

const ignoreStateChange = () => undefined

export interface DataTableInput<TData, TValue> {
  readonly columns: ColumnDef<TData, TValue>[]
  readonly data: TData[]
  readonly sorting?: SortingState | undefined
  readonly onSortingChange?: OnChangeFn<SortingState> | undefined
  readonly columnFilters?: ColumnFiltersState | undefined
  readonly onColumnFiltersChange?: OnChangeFn<ColumnFiltersState> | undefined
  readonly globalFilter?: string | undefined
  readonly onGlobalFilterChange?: OnChangeFn<string> | undefined
  readonly isLoading?: boolean | undefined
}

// A column's `header` and `cell` are what React's were: a string, or a function of the context. Where React's returned
// JSX, this one returns a function of `h`, so a cell is `({ row }) => (h) => Badge(h).children(row.original.role)`.
// A function that returns a string, a number, `null` or `undefined` works as it is.
const render = <Msg>(h: Html.H<Msg>, template: unknown, context: unknown): View.Input<Msg> => {
  const rendered: unknown = typeof template === 'function' ? template(context) : template
  if (typeof rendered === 'function') {
    return rendered(h)
  }
  if (typeof rendered === 'string') {
    return rendered
  }
  if (typeof rendered === 'number') {
    return String(rendered)
  }
  return null
}

// `DataTable(h, { columns, data, sorting, columnFilters, globalFilter, isLoading })`: the table of the administration
// pages, driven by `@tanstack/table-core` with every piece of state controlled by the caller. `onSortingChange` and the
// other change callbacks reach the table's own handlers (`column.toggleSorting`); a ported header that sorts sends its
// own message from its click handler instead, and the caller writes the state back into `sorting`.
export const DataTable = <Msg, TData, TValue>(
  h: Html.H<Msg>,
  {
    columns,
    data,
    sorting = DEFAULT_SORTING,
    onSortingChange,
    columnFilters = DEFAULT_COLUMN_FILTERS,
    onColumnFiltersChange,
    globalFilter = '',
    onGlobalFilterChange,
    isLoading = false,
  }: DataTableInput<TData, TValue>,
) => {
  const table = createTable<TData>({
    data,
    columns,
    state: {},
    onStateChange: ignoreStateChange,
    renderFallbackValue: null,
    onSortingChange,
    onColumnFiltersChange,
    onGlobalFilterChange,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  })
  table.setOptions((previous) => ({
    ...previous,
    state: { ...table.initialState, sorting, columnFilters, globalFilter },
  }))

  const columnSpan = String(columns.length)
  const emptyRow = (label: string) =>
    TableRow(h).children(TableCell(h, { class: 'h-24 text-center' }).attr('colspan', columnSpan).children(label))
  const rows = table.getRowModel().rows

  const bodyRows = () => {
    if (isLoading) {
      return emptyRow('Loading...')
    }
    if (!rows?.length) {
      return emptyRow('No data found.')
    }
    return rows.map((row) =>
      TableRow(h)
        .key(row.id)
        .children(
          row
            .getVisibleCells()
            .map((cell) =>
              TableCell(h)
                .key(cell.id)
                .children(render(h, cell.column.columnDef.cell, cell.getContext())),
            ),
        ),
    )
  }

  return h.div.class('rounded-md border overflow-x-auto').children(
    Table(h, { class: 'min-w-[400px]' }).children(
      TableHeader(h).children(
        table.getHeaderGroups().map((headerGroup) =>
          TableRow(h)
            .key(headerGroup.id)
            .children(
              headerGroup.headers.map((header) =>
                TableHead(h)
                  .key(header.id)
                  .children(
                    header.isPlaceholder ? null : render(h, header.column.columnDef.header, header.getContext()),
                  ),
              ),
            ),
        ),
      ),
      TableBody(h).children(bodyRows()),
    ),
  )
}

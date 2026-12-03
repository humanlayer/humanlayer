// The sorting of `@tanstack/table-core` v8 (`RowSorting` + `getSortedRowModel`) for a table whose Model holds the sorting
// state: the same toggle cycle, auto sort direction, auto sorting function and `sortUndefined: 1` handling.
// `@tanstack/table-core` itself is not a dependency of this app, and `@tanstack/react-table` is React.

export interface SortEntry {
	readonly id: string
	readonly desc: boolean
}

export type SortDirection = 'asc' | 'desc'

export interface SortColumn<Row> {
	readonly id: string
	// `enableSorting` of the column def.
	readonly canSort: boolean
	// The accessor: `row.getValue(id)`.
	readonly value: (row: Row) => unknown
	// A column def's own `sortingFn`, over the two accessor values.
	readonly sortingFn?: ((a: unknown, b: unknown) => number) | undefined
}

// SAFETY: JS `>` accepts any pair; the callers pass the accessor values the table-core sorting functions compared.
const greater = (a: unknown, b: unknown) => (a as number) > (b as number)

const compareBasic = (a: unknown, b: unknown) => (a === b ? 0 : greater(a, b) ? 1 : -1)

const toText = (value: unknown): string => {
	if (typeof value === 'number') {
		return Number.isNaN(value) || value === Infinity || value === -Infinity ? '' : String(value)
	}
	return typeof value === 'string' ? value : ''
}

const reSplitAlphaNumeric = /([0-9]+)/gm

const compareAlphanumeric = (aText: string, bText: string): number => {
	const a = aText.split(reSplitAlphaNumeric).filter(Boolean)
	const b = bText.split(reSplitAlphaNumeric).filter(Boolean)
	let index = 0
	while (index < a.length && index < b.length) {
		const aa = a[index] ?? ''
		const bb = b[index] ?? ''
		index += 1
		const an = Number.parseInt(aa, 10)
		const bn = Number.parseInt(bb, 10)
		if (Number.isNaN(an) && Number.isNaN(bn)) {
			if (aa > bb) {
				return 1
			}
			if (bb > aa) {
				return -1
			}
			continue
		}
		if (Number.isNaN(an) || Number.isNaN(bn)) {
			return Number.isNaN(an) ? -1 : 1
		}
		if (an > bn) {
			return 1
		}
		if (bn > an) {
			return -1
		}
	}
	return a.length - b.length
}

const alphanumeric = (a: unknown, b: unknown) => compareAlphanumeric(toText(a).toLowerCase(), toText(b).toLowerCase())

const text = (a: unknown, b: unknown) => compareBasic(toText(a).toLowerCase(), toText(b).toLowerCase())

const datetime = (a: unknown, b: unknown) => (greater(a, b) ? 1 : greater(b, a) ? -1 : 0)

// `getAutoSortingFn`: it looks at `flatRows.slice(10)`, the rows AFTER the tenth, so a short table is always `basic`.
const autoSortingFn = <Row>(column: SortColumn<Row>, rows: readonly Row[]): ((a: unknown, b: unknown) => number) => {
	let isString = false
	for (const row of rows.slice(10)) {
		const value = column.value(row)
		if (Object.prototype.toString.call(value) === '[object Date]') {
			return datetime
		}
		if (typeof value === 'string') {
			isString = true
			if (value.split(reSplitAlphaNumeric).length > 1) {
				return alphanumeric
			}
		}
	}
	return isString ? text : compareBasic
}

const sortingFnOf = <Row>(column: SortColumn<Row>, rows: readonly Row[]) =>
	column.sortingFn ?? autoSortingFn(column, rows)

// `getFirstSortDir`: a column whose first row holds a string sorts ascending first, any other descending first.
const firstSortDir = <Row>(column: SortColumn<Row>, rows: readonly Row[]): SortDirection => {
	const first = rows[0]
	return first !== undefined && typeof column.value(first) === 'string' ? 'asc' : 'desc'
}

// `column.getIsSorted()`.
export const sortedDirection = (sorting: readonly SortEntry[], columnId: string): false | SortDirection => {
	const entry = sorting.find((candidate) => candidate.id === columnId)
	if (!entry) {
		return false
	}
	return entry.desc ? 'desc' : 'asc'
}

// `column.getNextSortingOrder()`.
const nextSortingOrder = <Row>(
	column: SortColumn<Row>,
	rows: readonly Row[],
	sorting: readonly SortEntry[],
): false | SortDirection => {
	const first = firstSortDir(column, rows)
	const sorted = sortedDirection(sorting, column.id)
	if (!sorted) {
		return first
	}
	if (sorted !== first) {
		return false
	}
	return sorted === 'desc' ? 'asc' : 'desc'
}

// `column.toggleSorting(undefined, multi)`, which is what `getToggleSortingHandler()` calls (`multi` is a shift-click).
export const toggleSorting = <Row>(
	column: SortColumn<Row>,
	rows: readonly Row[],
	sorting: readonly SortEntry[],
	multi: boolean,
): readonly SortEntry[] => {
	const next = nextSortingOrder(column, rows, sorting)
	const nextDesc = next === 'desc'
	const existing = sorting.find((entry) => entry.id === column.id)
	const existingIndex = sorting.findIndex((entry) => entry.id === column.id)

	let action: 'add' | 'remove' | 'toggle' | 'replace'
	if (sorting.length > 0 && multi) {
		action = existing ? 'toggle' : 'add'
	} else if (sorting.length > 0 && existingIndex !== sorting.length - 1) {
		action = 'replace'
	} else if (existing) {
		action = 'toggle'
	} else {
		action = 'replace'
	}

	if (action === 'toggle' && !next) {
		action = 'remove'
	}

	if (action === 'add') {
		return [...sorting, { id: column.id, desc: nextDesc }]
	}
	if (action === 'toggle') {
		return sorting.map((entry) => (entry.id === column.id ? { ...entry, desc: nextDesc } : entry))
	}
	if (action === 'remove') {
		return sorting.filter((entry) => entry.id !== column.id)
	}
	return [{ id: column.id, desc: nextDesc }]
}

// `getSortedRowModel()`: stable, by each sort entry in turn, undefined values last in ascending order.
export const sortRows = <Row>(
	columns: readonly SortColumn<Row>[],
	rows: readonly Row[],
	sorting: readonly SortEntry[],
): readonly Row[] => {
	const available = sorting.flatMap((entry) => {
		const column = columns.find((candidate) => candidate.id === entry.id)
		return column?.canSort ? [{ entry, column, compare: sortingFnOf(column, rows) }] : []
	})
	if (rows.length === 0 || available.length === 0) {
		return rows
	}
	const indexed = rows.map((row, index) => ({ row, index }))
	indexed.sort((rowA, rowB) => {
		for (const { entry, column, compare } of available) {
			const aValue = column.value(rowA.row)
			const bValue = column.value(rowB.row)
			let sortInt = 0
			if (aValue === undefined || bValue === undefined) {
				sortInt = aValue === undefined && bValue === undefined ? 0 : aValue === undefined ? 1 : -1
			}
			if (sortInt === 0) {
				sortInt = compare(aValue, bValue)
			}
			if (sortInt !== 0) {
				return entry.desc ? -sortInt : sortInt
			}
		}
		return rowA.index - rowB.index
	})
	return indexed.map(({ row }) => row)
}

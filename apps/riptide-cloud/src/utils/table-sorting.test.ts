import { describe, expect, test } from 'vitest'

import { type SortColumn, sortedDirection, sortRows, toggleSorting } from './table-sorting'

interface Row {
	readonly name: string | null
	readonly count?: number
}

const name: SortColumn<Row> = { id: 'name', canSort: true, value: (row) => row.name }
const count: SortColumn<Row> = { id: 'count', canSort: true, value: (row) => row.count }
const rows: Row[] = [{ name: 'b', count: 2 }, { name: 'a' }, { name: 'c', count: 10 }]

describe('toggleSorting', () => {
	test('a string column sorts ascending first, then descending, then clears', () => {
		const first = toggleSorting(name, rows, [], false)
		expect(first).toEqual([{ id: 'name', desc: false }])
		const second = toggleSorting(name, rows, first, false)
		expect(second).toEqual([{ id: 'name', desc: true }])
		expect(toggleSorting(name, rows, second, false)).toEqual([])
	})

	test('a number column sorts descending first', () => {
		expect(toggleSorting(count, rows, [], false)).toEqual([{ id: 'count', desc: true }])
	})

	test('a shift-click adds a column to the sorting', () => {
		const sorting = toggleSorting(count, rows, [{ id: 'name', desc: false }], true)
		expect(sorting).toEqual([
			{ id: 'name', desc: false },
			{ id: 'count', desc: true },
		])
		expect(sortedDirection(sorting, 'count')).toBe('desc')
		expect(sortedDirection(sorting, 'other')).toBe(false)
	})
})

describe('sortRows', () => {
	test('sorts by the entries in turn', () => {
		expect(sortRows([name], rows, [{ id: 'name', desc: true }]).map((row) => row.name)).toEqual(['c', 'b', 'a'])
	})

	test('puts undefined values last when ascending and first when descending', () => {
		expect(sortRows([count], rows, [{ id: 'count', desc: false }]).map((row) => row.name)).toEqual(['b', 'c', 'a'])
		expect(sortRows([count], rows, [{ id: 'count', desc: true }]).map((row) => row.name)).toEqual(['a', 'c', 'b'])
	})

	test('keeps the order of the rows with no sorting', () => {
		expect(sortRows([name], rows, [])).toBe(rows)
	})
})

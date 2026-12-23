import { describe, expect, test } from 'vitest'

import {
	decideDelete,
	decideRow,
	type DeleteDecision,
	type PathFacts,
	type RowDecision,
} from '@/lib/task-folder/decide'

const facts = (changed: Partial<PathFacts>): PathFacts => ({
	disk: undefined,
	row: 'new',
	record: undefined,
	isEarlierSave: false,
	...changed,
})

describe('a row arrives', () => {
	test.each<[string, Partial<PathFacts>, RowDecision]>([
		['there is no file', {}, 'write'],
		['the file was removed here, and the cloud has a newer version', { record: 'old' }, 'write'],
		['the file was removed here, and the cloud does not know yet', { record: 'new' }, 'leave'],
		[
			'the file was removed here, and the row echoes an earlier save',
			{ record: 'newer', isEarlierSave: true },
			'leave',
		],
		['the file has the row content already', { disk: 'new', record: 'old' }, 'record'],
		['the file has the row content, with no record', { disk: 'new' }, 'record'],
		[
			'the row echoes a save that was replaced since',
			{ disk: 'newer', record: 'newer', isEarlierSave: true },
			'leave',
		],
		[
			'the row echoes a save, and the file was edited again',
			{ disk: 'edit', record: 'newer', isEarlierSave: true },
			'leave',
		],
		['the file is the last agreed version', { disk: 'old', record: 'old' }, 'write'],
		['only the file changed', { disk: 'edit', record: 'new' }, 'leave'],
		['both sides changed', { disk: 'edit', record: 'old' }, 'trash-then-write'],
		['there is no record, and the file differs', { disk: 'edit' }, 'trash-then-write'],
	])('%s', (_case, changed, decision) => {
		expect(decideRow(facts(changed))).toBe(decision)
	})

	test('never overwrites a file that neither the row nor the record knows', () => {
		const hashes = ['a', 'b', 'c', undefined]
		for (const disk of hashes)
			for (const record of hashes)
				for (const row of ['a', 'b', 'c'])
					for (const isEarlierSave of [true, false]) {
						const isKnown = disk === undefined || disk === row || disk === record
						if (!isKnown) expect(decideRow({ disk, record, row, isEarlierSave })).not.toBe('write')
					}
	})
})

describe('a deleted row arrives', () => {
	test.each<[string, Partial<PathFacts> & { hasRecords?: boolean }, DeleteDecision]>([
		['there is no file', { record: 'old' }, 'forget'],
		['the file has the deleted content', { disk: 'new' }, 'trash'],
		['the file is the last agreed version', { disk: 'old', record: 'old' }, 'trash'],
		['the file holds an edit', { disk: 'edit', record: 'new' }, 'leave'],
		[
			'the row echoes a save that was replaced since',
			{ disk: 'newer', record: 'newer', isEarlierSave: true },
			'leave',
		],
		['a new file took the name of an artifact that was deleted long ago', { disk: 'edit' }, 'leave'],
		['the host has no records for the task yet', { disk: 'edit', hasRecords: false }, 'trash'],
	])('%s', (_case, { hasRecords = true, ...changed }, decision) => {
		expect(decideDelete({ ...facts(changed), hasRecords })).toBe(decision)
	})
})

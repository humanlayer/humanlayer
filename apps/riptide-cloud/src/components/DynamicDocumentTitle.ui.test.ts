import { expect, it } from 'vitest'

import { documentTitleOf } from './DynamicDocumentTitle.ui'

type Model = Parameters<typeof documentTitleOf>[0]

const base: Model = { pathname: '/', taskId: null, artifactId: null, task: null, artifact: null }
const fallback = import.meta.env.VITE_PUBLIC_DEVSTACK_ID || 'HumanLayer Cloud'

it('falls back to the product name away from a task or artifact', () => {
	expect(documentTitleOf(base)).toBe(fallback)
})

it('titles a task by its name, and keeps the default while the row is missing or belongs to another task', () => {
	const open = { ...base, pathname: '/tasks/t1', taskId: 't1' }
	expect(documentTitleOf(open)).toBe(fallback)
	expect(documentTitleOf({ ...open, task: { id: 't1', name: 'Ship it' } })).toBe('Ship it | HumanLayer')
	expect(documentTitleOf({ ...open, task: { id: 'other', name: 'Other' } })).toBe(fallback)
})

it('titles an artifact by its file name, over a task', () => {
	const open = {
		...base,
		pathname: '/artifacts/a1',
		artifactId: 'a1',
		taskId: 't1',
		artifact: { id: 'a1', fileName: 'plan.md' },
		task: { id: 't1', name: 'Ship it' },
	}
	expect(documentTitleOf(open)).toBe('plan.md | HumanLayer')
})

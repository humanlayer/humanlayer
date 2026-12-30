import { describe, expect, it } from 'vitest'

import { effectivePublicPermission } from './artifact-public-permission'

const allowed = { publicLinksAllowed: true }
const live = { is_deleted: false }

describe('effectivePublicPermission', () => {
	it('treats a disabled compatibility bit as off', () => {
		expect(
			effectivePublicPermission({ ...live, share_enabled: false, public_permission: 'comment' }, allowed),
		).toBe('off')
	})

	it('treats legacy enabled rows as view', () => {
		expect(effectivePublicPermission({ ...live, share_enabled: true, public_permission: 'off' }, allowed)).toBe(
			'view',
		)
	})

	it('preserves aligned comment permission', () => {
		expect(effectivePublicPermission({ ...live, share_enabled: true, public_permission: 'comment' }, allowed)).toBe(
			'comment',
		)
	})

	it('treats every row as off when the org disallows public links', () => {
		const disallowed = { publicLinksAllowed: false }
		expect(effectivePublicPermission({ ...live, share_enabled: true, public_permission: 'view' }, disallowed)).toBe(
			'off',
		)
		expect(
			effectivePublicPermission({ ...live, share_enabled: true, public_permission: 'comment' }, disallowed),
		).toBe('off')
	})

	it('treats a deleted artifact as off, even if its row still says it is shared', () => {
		expect(
			effectivePublicPermission({ is_deleted: true, share_enabled: true, public_permission: 'comment' }, allowed),
		).toBe('off')
	})
})

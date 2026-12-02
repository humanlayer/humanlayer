import { HtmlServer } from '@effect/ui/html'
import type { OrganizationMember } from '@humanlayer/ui/administration/member'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { UserDetails } from './UserDetails.ui'

const user = {
	id: 'user_1',
	email: 'ada@example.com',
	firstName: 'Ada',
	lastName: 'Lovelace',
	role: 'member',
	status: 'active',
	createdAt: '2025-01-01T00:00:00.000Z',
	metricsAdvancedEnabled: false,
} as unknown as OrganizationMember

const render = (member: OrganizationMember) =>
	Effect.runPromise(HtmlServer.renderToHtml(UserDetails, { user: member }).pipe(Effect.map(({ html }) => html)))

it('draws the profile, the role action and the lifecycle actions of an active member', async () => {
	const html = await render(user)
	expect(html).toContain('User Details')
	expect(html).toContain('Ada Lovelace')
	expect(html).toContain('Change to Admin')
	expect(html).toContain('Deactivate User')
	expect(html).toContain('Remove from Organization')
	expect(html).not.toContain('Advanced metrics')
})

it('offers reactivation for an inactive member', async () => {
	const html = await render({ ...user, status: 'inactive' } as OrganizationMember)
	expect(html).toContain('Reactivate User')
	expect(html).not.toContain('Deactivate User')
})

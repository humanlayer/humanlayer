import { Story } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { expect } from 'vitest'

import type { LauncherV3TicketAttachment } from '@/modules/launcher-v3/launcher-v3-form'

import {
	GenerateIdentitySlug,
	GenerateTypedSlug,
	LauncherIdentityWired,
	LauncherIdentityWiredEvents,
	LauncherIdentityWiredMessage,
} from './LauncherIdentityWired.ui'

const ticket: LauncherV3TicketAttachment = {
	provider: 'linear',
	ticketId: 'ENG-1',
	name: '[ENG-1] Fix launch stalls',
	slug: 'eng-1-fix-launch-stalls',
	url: null,
	githubRepository: null,
}
const props = { title: '', slug: '', prompt: null, ticket: null } as const

it.effect('typing a title makes the slug follow it', () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherIdentityWired, props)
		s.send(LauncherIdentityWiredMessage.UpdatedIdentityTitle({ value: 'Fix stalls' })).expectExact(
			GenerateTypedSlug,
		)
		s.emitted(LauncherIdentityWiredEvents.UpdatedTitle({ value: 'Fix stalls' }))
		s.resolve(
			GenerateTypedSlug,
			LauncherIdentityWiredMessage.SucceededGenerateTypedSlug({ slug: 'fix-stalls-abc123' }),
		)
		s.emitted(LauncherIdentityWiredEvents.UpdatedSlug({ value: 'fix-stalls-abc123' }))
		expect(s.model.lastGeneratedSlug).toBe('fix-stalls-abc123')
	}),
)

it.effect('a slug the user wrote does not follow the title', () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherIdentityWired, { ...props, title: 'Old', slug: 'my-own-slug' })
		s.send(LauncherIdentityWiredMessage.UpdatedIdentityTitle({ value: 'New' }))
		s.emitted(LauncherIdentityWiredEvents.UpdatedTitle({ value: 'New' }))
		expect(s.pending).toHaveLength(0)
	}),
)

it.effect('an attached ticket names the task and reports the identity', () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherIdentityWired, { ...props, ticket })
		s.send(LauncherIdentityWiredMessage.StartedIdentityApplication({ source: 'ticket' })).expectExact(
			GenerateIdentitySlug,
		)
		expect(s.pending[0]?.command.args).toEqual({
			title: '[ENG-1] Fix launch stalls',
			slugBase: 'eng-1-fix-launch-stalls',
		})
		s.resolve(
			GenerateIdentitySlug,
			LauncherIdentityWiredMessage.SucceededGenerateIdentitySlug({
				title: '[ENG-1] Fix launch stalls',
				slug: 'eng-1-fix-launch-stalls-abc123',
			}),
		)
		s.emitted(
			LauncherIdentityWiredEvents.UpdatedTitle({ value: '[ENG-1] Fix launch stalls' }),
			LauncherIdentityWiredEvents.UpdatedSlug({ value: 'eng-1-fix-launch-stalls-abc123' }),
			LauncherIdentityWiredEvents.GeneratedIdentity(),
		)
		expect(s.model.lastGeneratedTitle).toBe('[ENG-1] Fix launch stalls')
	}),
)

it.effect('a title the user wrote wins over the ticket', () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherIdentityWired, { ...props, title: 'Mine', slug: 'mine', ticket })
		s.send(LauncherIdentityWiredMessage.StartedIdentityApplication({ source: 'ticket' }))
		expect(s.pending).toHaveLength(0)
	}),
)

it.effect('declares the debounce, the query and the ticket application as Subscriptions', () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherIdentityWired, { ...props, ticket })
		expect(s.subscriptions).toEqual([
			'debounced-prompt:""',
			'generated-title:"",false',
			'apply-ticket-identity:"linear:ENG-1"',
		])
	}),
)

import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'

import { ConsumeUpdateCheckSearch, UpdatesSettingsRoute, UpdatesSettingsRouteMessage } from './updates.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

it('follows the updateCheck search param through one subscription', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(UpdatesSettingsRoute, {})
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['update-check-search'])
		}),
	))

it('does nothing without the param', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(UpdatesSettingsRoute, {})
			s.send(UpdatesSettingsRouteMessage.ChangedUpdateCheckSearch({ requested: false }))
			expect(s.pending).toHaveLength(0)
		}),
	))

it('checks once and drops the param when the page is opened with it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(UpdatesSettingsRoute, {})
			s.send(UpdatesSettingsRouteMessage.ChangedUpdateCheckSearch({ requested: true }))
				.sent(UpdateProvider, UpdateProviderMessage.RequestedCheckNow())
				.expectExact(ConsumeUpdateCheckSearch)
				.resolve(ConsumeUpdateCheckSearch, Component.noop)
		}),
	))

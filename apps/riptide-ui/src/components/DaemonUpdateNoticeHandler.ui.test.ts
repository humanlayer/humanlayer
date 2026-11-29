import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { buildConfig } from '@/lib/config'

import {
	DaemonUpdateNoticeHandler,
	DaemonUpdateNoticeHandlerMessage as Message,
	describeOutdatedHosts,
	ShowDaemonNotice,
} from './DaemonUpdateNoticeHandler.ui'

const host = { hostId: 'h1', hostName: 'laptop', daemonVersion: '1', isUpdatable: true, hasOldSelfUpdater: false }
const ready = (runningSessionCount: number) => ({
	outdatedHosts: [{ ...host, runningSessionCount }],
	targetDaemonVersion: '2',
	isReady: true,
})

it('words the notice by the count of daemons and the sessions an update stops', () => {
	expect(describeOutdatedHosts(1, 0)).toBe('1 daemon runs an older version than this app')
	expect(describeOutdatedHosts(3, 0)).toBe('3 daemons run an older version than this app')
	expect(describeOutdatedHosts(2, 1)).toBe(
		'2 daemons run an older version than this app. Updating stops 1 running session.',
	)
})

it('shows the notice once for a ready list with an outdated daemon', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(DaemonUpdateNoticeHandler, {})
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual([
				'last-noticed-app-version',
				'outdated-hosts',
			])
			s.send(Message.ChangedOutdatedHosts({ read: { ...ready(0), isReady: false } })).expectNone()
			s.send(
				Message.ChangedOutdatedHosts({ read: { outdatedHosts: [], targetDaemonVersion: '2', isReady: true } }),
			)
				.expectNone()
				.send(Message.ChangedOutdatedHosts({ read: ready(0) }))
				.expectExact(ShowDaemonNotice)
				.resolve(ShowDaemonNotice, Component.noop)
				// The store has not answered yet: the notice is not asked for twice.
				.send(Message.ChangedOutdatedHosts({ read: ready(1) }))
				.expectNone()
				.send(Message.ChangedLastNoticedAppVersion({ version: buildConfig.version }))
				.expectNone()
				.send(Message.ChangedOutdatedHosts({ read: ready(1) }))
				.expectNone()
		}).pipe(Effect.scoped),
	))

it('shows nothing for a version that was noticed already', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(DaemonUpdateNoticeHandler, {})
			s.send(Message.ChangedLastNoticedAppVersion({ version: buildConfig.version }))
				.send(Message.ChangedOutdatedHosts({ read: ready(0) }))
				.expectNone()
		}).pipe(Effect.scoped),
	))

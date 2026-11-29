import { type Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { ChevronDown, GitCommitHorizontal, GitPullRequest } from 'lucide'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { sessionStream } from '@/minimalist/lib/data.ui'
import { type GitPrefs, readGitPrefs } from '@/minimalist/lib/git-prefs'
import { gitPrefsStream } from '@/minimalist/lib/git-prefs.ui'
import { commitPrompt, pullRequestPrompt } from '@/minimalist/lib/git-prompts'
import { askToast } from '@/minimalist/lib/send'
import { ActionState, canRunAction, idleAction, settledAction, startedAction } from '@/minimalist/lib/use-action.ui'

import { Menu, MenuLabel } from './Menu.ui'
import { askAgent, runningOf } from './PullRequestPanel.ui'

type SessionRead = Stream.Success<ReturnType<typeof sessionStream>>

// The React menus were drawn in a portal, outside `.ship`. In place they sit inside it and would take `.ship .btn`'s
// compact size: this puts the plain `.btn` size back on the buttons in the menus.
const MENU_BUTTON = { height: '28px', padding: '0 10px' } as const

const OpenMenu = Schema.NullOr(Schema.Literals(['commit', 'pr']))

export const ShipActionsProps = Schema.Struct({ sessionId: Schema.String })
export type ShipActionsProps = typeof ShipActionsProps.Type

export const ShipActionsEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })
export type ShipActionsEvents = typeof ShipActionsEvents.Type

export const ShipActionsMessage = UiSchema.TaggedEnum({
	ChangedSession: { read: opaque<SessionRead>() },
	ChangedGitPrefs: { prefs: opaque<GitPrefs>() },
	ClickedCommit: {},
	ClickedOpenPullRequest: {},
	RequestedCloseMenu: {},
	UpdatedCommitMessage: { message: Schema.String },
	UpdatedInstructions: { instructions: Schema.String },
	ToggledDraft: { checked: Schema.Boolean },
	SubmittedCommit: {},
	ClickedPush: {},
	ClickedCommitAndPush: {},
	SubmittedPullRequest: {},
	SettledAsk: { ok: Schema.Boolean, toast: Schema.String },
})

const ShipActionsModel = Schema.Struct({
	open: OpenMenu,
	message: Schema.String,
	instructions: Schema.String,
	draft: Schema.Boolean,
	session: opaque<SessionRead>(),
	gitPrefs: opaque<GitPrefs>(),
	agent: ActionState,
})

type ShipUpdate = Component.Update<
	typeof ShipActionsModel.Type,
	typeof ShipActionsMessage.Type,
	typeof ShipActionsEvents.Type,
	ShipActionsProps
>

/**
 * Commit, push and open a PR. Each button sends the agent a plain message, so git runs on the host under the usual
 * approvals and the transcript shows it. A toast to show comes back as `RequestedToast`.
 *   ShipActions(h, { props: { sessionId }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const ShipActions = Html.component({
	name: 'MinimalistShipActions',
	props: ShipActionsProps,
	model: ShipActionsModel,
	message: ShipActionsMessage,
	events: ShipActionsEvents,
	restore: false,
}).make({
	init: () => {
		const prefs = readGitPrefs()
		return {
			open: null,
			message: '',
			instructions: '',
			draft: prefs.draftPullRequests,
			session: noLiveQueryRead(),
			gitPrefs: prefs,
			agent: idleAction,
		}
	},
	update: {
		ChangedSession: ($, { read }) => $.evolve({ session: read }),
		ChangedGitPrefs: ($, { prefs }) => $.evolve({ gitPrefs: prefs }),
		ClickedCommit: ($) => $.evolve({ open: 'commit' }),
		ClickedOpenPullRequest: ($) => $.evolve({ open: 'pr', draft: $.model.gitPrefs.draftPullRequests }),
		RequestedCloseMenu: ($) => $.evolve({ open: null }),
		UpdatedCommitMessage: ($, { message }) => $.evolve({ message }),
		UpdatedInstructions: ($, { instructions }) => $.evolve({ instructions }),
		ToggledDraft: ($, { checked }) => $.evolve({ draft: checked }),
		SubmittedCommit: ($) => ask($, commitPrompt($.model.message, false), 'Commit'),
		ClickedPush: ($) => ask($, 'Push the current branch.', 'Push'),
		ClickedCommitAndPush: ($) => ask($, commitPrompt($.model.message, true), 'Commit and push'),
		SubmittedPullRequest: ($) => ask($, pullRequestPrompt($.model.draft, $.model.instructions), 'Open a PR'),
		SettledAsk: ($, { ok, toast }) => {
			const settled = $.evolve({ agent: settledAction('toast', ok, toast) })
			const toasted = settled.emit(ShipActionsEvents.RequestedToast({ text: toast }))
			return ok ? toasted.evolve({ open: null, message: '', instructions: '' }) : toasted
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('session', [props.sessionId], ([sessionId]) =>
			sessionStream(sessionId).pipe(Stream.map((read) => ShipActionsMessage.ChangedSession({ read }))),
		),
		Subscription.make(
			'git-prefs',
			gitPrefsStream().pipe(Stream.map((prefs) => ShipActionsMessage.ChangedGitPrefs({ prefs }))),
		),
	],
	view: (h, model) => {
		const { open, message, instructions, draft, agent } = model
		const commitAnchor = h.id('commit')
		const prAnchor = h.id('pr')
		return h.span.class('ship').children(
			h.button
				.attrs({ type: 'button', id: commitAnchor })
				.class('btn')
				.on('click', ShipActionsMessage.ClickedCommit())
				.children(
					Icon(h, 'GitCommitHorizontal', GitCommitHorizontal, { class: 'i sm', strokeWidth: 1.6 }),
					'Commit',
					Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
				),
			h.button
				.attrs({ type: 'button', id: prAnchor })
				.class('btn')
				.on('click', ShipActionsMessage.ClickedOpenPullRequest())
				.children(Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i sm', strokeWidth: 1.6 }), 'Open PR'),
			Menu(h, {
				key: 'commit-menu',
				props: { anchorId: commitAnchor, open: open === 'commit', placement: 'below-end', width: 320 },
				onEmit: { RequestedClose: () => ShipActionsMessage.RequestedCloseMenu() },
				slots: {
					body: [
						h.form
							.key('commit-form')
							.class('ship-form')
							.on('submit', ShipActionsMessage.SubmittedCommit())
							.children(
								MenuLabel(h).children('Commit message'),
								h.textarea
									.attrs({
										rows: '3',
										'aria-label': 'Commit message',
										placeholder: 'Leave blank and the agent writes one',
									})
									.value(message)
									.on('input', ({ value }) =>
										ShipActionsMessage.UpdatedCommitMessage({ message: value }),
									)
									.on(
										'keydown',
										({ key, meta, ctrl }) =>
											key === 'Enter' && (meta || ctrl)
												? ShipActionsMessage.SubmittedCommit()
												: undefined,
										{ preventDefault: true },
									),
								h.div
									.class('acts')
									.children(
										h.button
											.attrs({ type: 'button' })
											.class('btn ghost')
											.style(MENU_BUTTON)
											.disabled(agent.pending)
											.on('click', ShipActionsMessage.ClickedPush())
											.children('Push'),
										h.span.class('sp'),
										h.button
											.attrs({ type: 'button' })
											.class('btn')
											.style(MENU_BUTTON)
											.disabled(agent.pending)
											.on('click', ShipActionsMessage.ClickedCommitAndPush())
											.children('Commit and push'),
										h.button
											.attrs({ type: 'submit' })
											.class('btn primary')
											.style(MENU_BUTTON)
											.disabled(agent.pending)
											.children('Commit ', h.span.class('kbd inv').children('⌘⏎')),
									),
							),
					],
				},
			}),
			Menu(h, {
				key: 'pr-menu',
				props: { anchorId: prAnchor, open: open === 'pr', placement: 'below-end', width: 320 },
				onEmit: { RequestedClose: () => ShipActionsMessage.RequestedCloseMenu() },
				slots: {
					body: [
						h.form
							.key('pr-form')
							.class('ship-form')
							.on('submit', ShipActionsMessage.SubmittedPullRequest())
							.children(
								MenuLabel(h).children('Instructions for the PR'),
								h.textarea
									.attrs({
										rows: '3',
										'aria-label': 'Instructions for the PR',
										placeholder: 'Optional. For example, link the ticket.',
									})
									.value(instructions)
									.on('input', ({ value }) =>
										ShipActionsMessage.UpdatedInstructions({ instructions: value }),
									),
								h.label.class('check-row').children(
									h.input
										.attrs({ type: 'checkbox' })
										.checked(draft)
										.on('change', ({ checked }) => ShipActionsMessage.ToggledDraft({ checked })),
									'Open as a draft',
								),
								h.div
									.class('acts')
									.children(
										h.span.class('sp'),
										h.button
											.attrs({ type: 'submit' })
											.class('btn primary')
											.style(MENU_BUTTON)
											.disabled(agent.pending)
											.children('Open PR'),
									),
							),
					],
				},
			}),
		)
	},
})

// `useAskAgent(sessionId).ask(text, askToast(request))`: one request at a time; a busy session queues the message.
function ask($: ShipUpdate, text: string, request: string) {
	return canRunAction($.model.agent)
		? $.evolve({ agent: startedAction }).run(
				askAgent(
					{
						sessionId: $.props.sessionId,
						text: () => text,
						running: runningOf($.model.session),
						toast: askToast(request),
					},
					ShipActionsMessage.SettledAsk,
				),
			)
		: $.model
}

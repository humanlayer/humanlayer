import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { SessionLabelBadge } from '@humanlayer/ui/components/session-label-badge.ui'
import { UnreadBullet } from '@humanlayer/ui/components/sidebar/status-indicators.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { TableCell, TableRow } from '@humanlayer/ui/components/table.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { Effect, Schema } from 'effect'
import { Archive, ArchiveRestore, Ellipsis, Link, Pencil, ShieldOff, TriangleAlert } from 'lucide'
import { toast } from 'sonner'

import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'
import { commandPaletteActionStream, commandPaletteActionToken } from '@/hooks/useCommandPaletteAction.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copySessionDeepLink, getSessionShareUrl } from '@/utils/sharing-links'

import { cn } from '../../lib/utils'
import type { TableSession } from './types'
import { getSessionStatusClass } from './types'

const COPY_SESSION_URL_ID = 'copy-session-url'

const SHARE_ITEM = 'share'
const ARCHIVE_ITEM = 'archive'
const BYPASS_ITEM = 'bypass'

type TitleLinkTarget = 'draft' | 'session'

const TitleLinkTargetSchema = Schema.Literals(['draft', 'session'])

export const SessionTableRowProps = Schema.Struct({
	session: opaque<TableSession>(),
	isFocused: Schema.Boolean,
	isDraftsView: Schema.Boolean,
	hideTaskColumn: Schema.Boolean,
	// Show "Created By" column with user avatar and name
	showCreatedBy: Schema.Boolean,
	// Hide non-essential columns (Labels, Working Directory, Last Activity)
	compactMode: Schema.Boolean,
	// Org members map for resolving user names/avatars
	orgMembers: Schema.optional(opaque<Map<string, OrgMember>>()),
	// Hide action menu (for archived views where actions don't apply)
	hideActionMenu: Schema.Boolean,
	// Hide share link action (when parent task is not shared with org)
	isShareLinkHidden: Schema.Boolean,
	// Hide archive action in row menu (for shared tasks viewed by non-owners)
	isArchiveActionHidden: Schema.Boolean,
	// Hide bypass permissions action in row menu (for shared tasks viewed by non-owners)
	isBypassActionHidden: Schema.Boolean,
	isEditing: Schema.Boolean,
	editValue: Schema.String,
})

// The React callbacks: `onEditChange`, `onEditSave`, `onEditCancel`, `onStartEdit`, `onRowClick`, `onRowMouseEnter`,
// `onRowMouseLeave`, `onOpenArchiveDialog` and `onOpenBypassDialog`. `renderSessionStatus` is the `status` slot.
export const SessionTableRowEvents = UiSchema.TaggedEnum({
	UpdatedEditValue: { value: Schema.String },
	RequestedSaveEdit: {},
	RequestedCancelEdit: {},
	RequestedStartEdit: {},
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
	RequestedOpenArchiveDialog: {},
	RequestedOpenBypassDialog: {},
})

const SessionTableRowMessage = UiSchema.TaggedEnum({
	UpdatedEditInput: { value: Schema.String },
	PressedEnterInEditInput: {},
	PressedEscapeInEditInput: {},
	ClickedSaveEdit: {},
	ClickedCancelEdit: {},
	ClickedStartEdit: {},
	ClickedRow: {},
	EnteredRow: {},
	LeftRow: {},
	ClickedTitleLink: {},
	PreloadedTitleLink: {},
	PickedActionMenuItem: { value: Schema.String },
})

// `<RouterLink to="/sessions/draft" search={{ draftId, taskId }}>` and `<RouterLink to="/sessions/$sessionId">`.
const titleLinkOptions = (target: TitleLinkTarget, sessionId: string, taskId: string | undefined) =>
	target === 'draft'
		? ({ to: '/sessions/draft', search: { draftId: sessionId, taskId } } as const)
		: ({ to: '/sessions/$sessionId', params: { sessionId } } as const)

// The link's click: an in-app navigation.
const GoToTitleLink = Command.make(
	'app/session-table/GoToTitleLink',
	{
		args: {
			target: TitleLinkTargetSchema,
			sessionId: Schema.String,
			taskId: Schema.optional(Schema.String),
		},
	},
	({ target, sessionId, taskId }) =>
		navigate(titleLinkOptions(target, sessionId, taskId)).pipe(Effect.as(Component.noop)),
)

// `<RouterLink preload="intent">`: load the target route's code and data when the pointer or focus arrives.
const PreloadTitleLink = Command.make(
	'app/session-table/PreloadTitleLink',
	{
		args: {
			target: TitleLinkTargetSchema,
			sessionId: Schema.String,
			taskId: Schema.optional(Schema.String),
		},
	},
	({ target, sessionId, taskId }) =>
		Effect.promise(() =>
			readRouter()
				.preloadRoute(titleLinkOptions(target, sessionId, taskId))
				.then(
					() => undefined,
					() => undefined,
				),
		).pipe(Effect.as(Component.noop)),
)

// The share item's click: copy the link, then toast.
const CopySessionShareLink = Command.make(
	'app/session-table/CopySessionShareLink',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(getSessionShareUrl(sessionId))).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Session share link copied to clipboard'))),
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

// The edit field's `autoFocus`.
const FocusEditInput = Mount.make('FocusEditInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const SessionTableRowDef = Html.component({
	name: 'SessionTableRow',
	props: SessionTableRowProps,
	model: Schema.Struct({ token: opaque<symbol>() }),
	message: SessionTableRowMessage,
	events: SessionTableRowEvents,
	slots: ['status'],
	restore: false,
})

type RowProps = typeof SessionTableRowProps.Type

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const createdByCell = <Msg>(h: Html.H<Msg>, session: TableSession, orgMembers: Map<string, OrgMember> | undefined) => {
	const { createdByUserId } = session
	if (!createdByUserId) {
		return TableCell(h).children(h.span.class('text-muted-foreground').children('-'))
	}
	const member = orgMembers?.get(createdByUserId)
	if (!member) {
		return TableCell(h).children(h.span.class('text-muted-foreground').children(createdByUserId.slice(0, 8)))
	}
	const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email
	const initials =
		member.firstName || member.lastName
			? `${member.firstName?.[0] || ''}${member.lastName?.[0] || ''}`.toUpperCase()
			: member.email
				? member.email[0]?.toUpperCase()
				: '?'
	return TableCell(h).children(
		h.div.class('flex items-center gap-2 min-w-0').children(
			Avatar(h, {
				key: 'created-by',
				props: { src: member.profilePictureUrl ?? '' },
				view: (avatar) =>
					AvatarRoot(h, avatar, { class: 'h-5 w-5 shrink-0' }).children(
						AvatarImage(h, avatar, { alt: fullName }),
						AvatarFallback(h, avatar, { class: 'text-[10px]' })?.children(initials),
					),
			}),
			h.span.class('text-sm truncate').children(fullName),
		),
	)
}

export const SessionTableRow = SessionTableRowDef.make({
	init: () => ({ token: commandPaletteActionToken(COPY_SESSION_URL_ID) }),
	update: {
		UpdatedEditInput: ($, { value }) => $.emit(SessionTableRowEvents.UpdatedEditValue({ value })),
		PressedEnterInEditInput: ($) => $.emit(SessionTableRowEvents.RequestedSaveEdit()),
		PressedEscapeInEditInput: ($) => $.emit(SessionTableRowEvents.RequestedCancelEdit()),
		ClickedSaveEdit: ($) => $.emit(SessionTableRowEvents.RequestedSaveEdit()),
		ClickedCancelEdit: ($) => $.emit(SessionTableRowEvents.RequestedCancelEdit()),
		ClickedStartEdit: ($) => $.emit(SessionTableRowEvents.RequestedStartEdit()),
		ClickedRow: ($) => $.emit(SessionTableRowEvents.ClickedRow()),
		EnteredRow: ($) => $.emit(SessionTableRowEvents.EnteredRow()),
		LeftRow: ($) => $.emit(SessionTableRowEvents.LeftRow()),
		ClickedTitleLink: ($) =>
			$.run(
				GoToTitleLink.make({
					target: $.props.session.status === 'draft' ? 'draft' : 'session',
					sessionId: $.props.session.id,
					taskId: $.props.session.taskId,
				}),
			),
		PreloadedTitleLink: ($) =>
			$.run(
				PreloadTitleLink.make({
					target: $.props.session.status === 'draft' ? 'draft' : 'session',
					sessionId: $.props.session.id,
					taskId: $.props.session.taskId,
				}),
			),
		PickedActionMenuItem: ($, { value }) => {
			if (value === SHARE_ITEM) {
				return $.run(CopySessionShareLink.make({ sessionId: $.props.session.id }))
			}
			if (value === ARCHIVE_ITEM) {
				return $.emit(SessionTableRowEvents.RequestedOpenArchiveDialog())
			}
			if (value === BYPASS_ITEM) {
				return $.emit(SessionTableRowEvents.RequestedOpenBypassDialog())
			}
			return $.model
		},
	},
	subscriptions: ({ props, model }) => [
		// "Copy Session URL" for the focused row. Drafts are excluded because they have no `/sessions/$sessionId` route until launched.
		// The palette entry has no icon: the registry's `icon` is a React component.
		props.isFocused &&
			props.session.status !== 'draft' &&
			Subscription.make('copy-session-url', [props.session.id], ([sessionId]) =>
				commandPaletteActionStream(model.token, {
					id: COPY_SESSION_URL_ID,
					label: 'Copy Session URL',
					shortcut: hotkeysCatalog.global.shortcuts.copyPrimaryUrl.display,
					enabled: true,
					onSelect: () => void copySessionDeepLink(sessionId),
				}),
			),
	],
	view: (h) => {
		const props: RowProps = h.props
		const { session } = props
		const displayTitle = session.title || session.summary || session.query || ''
		const titleTarget: TitleLinkTarget = session.status === 'draft' ? 'draft' : 'session'
		const titleHref = hrefOf(titleLinkOptions(titleTarget, session.id, session.taskId))

		const titleClick = (click: Parameters<typeof isPlainLeftClick>[0]) =>
			isPlainLeftClick(click) ? SessionTableRowMessage.ClickedTitleLink() : undefined

		const titleTooltip = (key: string, text: string, triggerClass: string, contentClass: string) =>
			Tooltip(h, {
				key,
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(
						tooltip,
						h.span
							.class(triggerClass)
							// React's `onClick={(e) => e.stopPropagation()}` on the link: the innermost handler wins here, and the tooltip's trigger has one of its own, so the link's navigation sits on the trigger too.
							.on('click', titleClick, { preventDefault: true }),
					).children(
						text,
						TooltipContent(h, tooltip, {
							class: contentClass,
							children: [h.span.children(displayTitle || 'No title')],
						}),
					),
			})

		const titleLink = h.a
			.key(titleTarget)
			.attr('href', titleHref)
			.class('block truncate no-underline')
			.on('click', titleClick, { preventDefault: true })
			.on('mouseenter', SessionTableRowMessage.PreloadedTitleLink())
			.on('focus', SessionTableRowMessage.PreloadedTitleLink())
			.children(
				titleTooltip(`${titleTarget}-title`, displayTitle, 'cursor-help', 'max-w-[600px] pointer-events-none'),
			)

		const statusCell = TableCell(h, { class: 'relative pl-16' }).children(
			session.isUnread &&
				h.span
					.class('absolute left-6 top-1/2 -translate-y-1/2 inline-flex items-center justify-center')
					.children(UnreadBullet(h)),
			h.div.class('flex items-center gap-1.5').children(
				session.status !== 'failed' &&
					session.dangerouslySkipPermissions &&
					Icon(h, 'ShieldOff', ShieldOff, {
						class: 'inline-block w-4 h-4 text-[var(--terminal-error)] animate-pulse-error shrink-0',
						strokeWidth: 3,
					}),
				session.status !== 'failed' &&
					session.autoAcceptEdits &&
					!session.dangerouslySkipPermissions &&
					h.span
						.class('text-[var(--terminal-warning)] text-base leading-none animate-pulse-warning shrink-0')
						.children('⏵⏵'),
				session.status === 'running' &&
					SyncGridAnimation(h, {
						variant: 'ring',
						synchronized: true,
						size: 'sm',
						class: 'text-[var(--terminal-success)] shrink-0',
					}),
				session.status === 'interrupt_requested' &&
					SyncGridAnimation(h, {
						variant: 'ring',
						synchronized: true,
						size: 'sm',
						class: 'text-[var(--terminal-warning)] shrink-0',
					}),
				session.status === 'lost' &&
					Icon(h, 'TriangleAlert', TriangleAlert, {
						class: 'h-4 w-4 shrink-0 text-[var(--terminal-warning)]',
						strokeWidth: 2,
					}),
				(session.status === 'launching' ||
					session.status === 'ready_for_launch' ||
					session.status === 'resuming') &&
					SyncGridAnimation(h, {
						variant: 'snake',
						synchronized: true,
						size: 'sm',
						speed: 120,
						class: 'text-muted-foreground shrink-0',
					}),
				// React looked the class up with the status NODE, which is never a status name: the lookup falls to its default.
				h.span.class(getSessionStatusClass(undefined)).children(h.slots.status),
			),
		)

		const titleCell = TableCell(h, { class: cn('max-w-[300px]', props.isDraftsView && 'pl-16') }).children(
			props.isEditing
				? h.div
						.key('editing')
						.class('flex items-center gap-2')
						.children(
							Input(h, { class: 'h-7 text-sm' })
								.value(props.editValue)
								.on('input', ({ value }) => SessionTableRowMessage.UpdatedEditInput({ value }))
								.on(
									'keydown',
									({ key }) => {
										if (key === 'Enter') {
											return SessionTableRowMessage.PressedEnterInEditInput()
										}
										return key === 'Escape'
											? SessionTableRowMessage.PressedEscapeInEditInput()
											: undefined
									},
									{ preventDefault: true },
								)
								// React's `stopPropagation()` on the field's click: a handler of any kind keeps the row's click off it.
								.on('click', () => undefined)
								.onMount(FocusEditInput()),
							Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-2' })
								.on('click', SessionTableRowMessage.ClickedSaveEdit())
								.children('Save'),
							Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-2' })
								.on('click', SessionTableRowMessage.ClickedCancelEdit())
								.children('Cancel'),
						)
				: h.div
						.key('title')
						.class('flex items-center gap-2 group min-w-0')
						.children(
							titleLink,
							Button(h, {
								size: 'sm',
								variant: 'ghost',
								class: 'h-5 w-5 p-0 opacity-0 group-hover:opacity-100 transition-opacity shrink-0',
							})
								.on('click', SessionTableRowMessage.ClickedStartEdit())
								.children(Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3' })),
						),
		)

		const labelsCell = TableCell(h).children(
			Array.isArray(session.labels) &&
				session.labels.length > 0 &&
				h.div
					.class('flex gap-1 flex-wrap')
					.children(session.labels.map((label) => SessionLabelBadge(h, { label })?.key(label.name))),
		)

		const taskCell = TableCell(h, { class: 'max-w-[150px]' }).children(
			session.taskName
				? Tooltip(h, {
						key: 'task-name',
						props: {},
						view: (tooltip) =>
							TooltipSpanTrigger(tooltip, h.span.class('block truncate cursor-help text-sm')).children(
								session.taskName,
								TooltipContent(h, tooltip, {
									class: 'max-w-[400px] pointer-events-none',
									children: [h.span.children(session.taskName)],
								}),
							),
					})
				: h.span.class('text-muted-foreground').children('-'),
		)

		const workingDirectoryCell = TableCell(h, { class: 'max-w-[200px]' }).children(
			Tooltip(h, {
				key: 'working-directory',
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(
						tooltip,
						h.span.class('block truncate cursor-help text-sm').style({
							direction: 'rtl',
							textAlign: 'left',
							overflow: 'hidden',
							whiteSpace: 'nowrap',
							textOverflow: 'ellipsis',
						}),
					).children(
						h.bdo
							.attr('dir', 'ltr')
							.style({ unicodeBidi: 'bidi-override' })
							.children(session.workingDirectory || '-'),
						TooltipContent(h, tooltip, {
							class: 'max-w-[600px] pointer-events-none',
							children: [
								h.span
									.class('font-mono text-sm')
									// The popup sits inside the rtl trigger; Radix portalled it to <body>, which is ltr.
									.style({ direction: 'ltr', unicodeBidi: 'isolate' })
									.children(session.workingDirectory || 'No working directory'),
							],
						}),
					),
			}),
		)

		const lastActivityCell = TableCell(h).children(
			Tooltip(h, {
				key: 'last-activity',
				props: {},
				view: (tooltip) =>
					TooltipSpanTrigger(tooltip, h.span.class('cursor-help')).children(
						formatCompactRelativeTime(session.lastActivityAt),
						TooltipContent(h, tooltip, {
							class: 'pointer-events-none',
							children: [formatLocalAbsoluteTime(session.lastActivityAt)],
						}),
					),
			}),
		)

		const menuItems = [
			{
				value: SHARE_ITEM,
				label: 'Copy Session Share Link',
				shown: !props.isShareLinkHidden,
			},
			{
				value: ARCHIVE_ITEM,
				label: session.archived ? 'Unarchive' : 'Archive',
				shown: !props.isArchiveActionHidden,
			},
			{
				value: BYPASS_ITEM,
				label: `${session.dangerouslySkipPermissions ? 'Disable' : 'Enable'} Bypass Permissions`,
				shown: !props.isBypassActionHidden,
			},
		]
			.filter((item) => item.shown)
			.map(({ value, label }) => ({ value, label }))

		const actionMenuCell = DropdownMenu(h, {
			props: { items: menuItems, align: 'end' },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => SessionTableRowMessage.PickedActionMenuItem({ value }),
			},
			view: (menu) =>
				TableCell(h, { class: 'w-[40px] pr-4' }).children(
					DropdownMenuContent(h, menu, {
						children: [
							!props.isShareLinkHidden &&
								DropdownMenuItem(h, menu, {
									value: SHARE_ITEM,
									class: 'group cursor-pointer',
									children: [
										Icon(h, 'Link', Link, {
											class: 'h-4 w-4 mr-2 group-hover:text-background group-focus:text-accent-foreground',
										}),
										h.span.class('group-hover:text-background').children('Copy Session Share Link'),
									],
								}).key(SHARE_ITEM),
							!props.isArchiveActionHidden &&
								!props.isShareLinkHidden &&
								DropdownMenuSeparator(h, menu).key('separator-archive'),
							!props.isArchiveActionHidden &&
								DropdownMenuItem(h, menu, {
									value: ARCHIVE_ITEM,
									class: 'group cursor-pointer',
									children: [
										session.archived
											? Icon(h, 'ArchiveRestore', ArchiveRestore, {
													class: 'h-4 w-4 mr-2 group-focus:text-accent-foreground',
												})
											: Icon(h, 'Archive', Archive, {
													class: 'h-4 w-4 mr-2 group-focus:text-accent-foreground',
												}),
										session.archived ? 'Unarchive' : 'Archive',
									],
								}).key(ARCHIVE_ITEM),
							!props.isBypassActionHidden && DropdownMenuSeparator(h, menu).key('separator-bypass'),
							!props.isBypassActionHidden &&
								DropdownMenuItem(h, menu, {
									value: BYPASS_ITEM,
									class: 'group cursor-pointer',
									children: [
										Icon(h, 'ShieldOff', ShieldOff, {
											class: 'h-4 w-4 mr-2 group-focus:text-accent-foreground',
										}),
										`${session.dangerouslySkipPermissions ? 'Disable' : 'Enable'} Bypass Permissions`,
									],
								}).key(BYPASS_ITEM),
						],
					}),
					DropdownMenuTrigger(
						menu,
						Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6 cursor-pointer' })
							.attr('aria-label', 'Session actions')
							// React's `stopPropagation()` on the trigger's click: see the edit field.
							.on('click', () => undefined),
					).children(
						Icon(h, 'Ellipsis', Ellipsis, {
							class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
						}),
					),
				),
		})

		return TableRow(h, {
			class: cn(
				'cursor-pointer transition-colors duration-200 border-l-2! border-b-0',
				props.isFocused
					? ['border-l-[var(--terminal-accent)]!', 'bg-accent/10']
					: ['border-l-transparent!', 'hover:bg-transparent!'],
				session.archived && 'opacity-60',
			),
		})
			.attr('data-session-id', session.id)
			.on('mouseenter', SessionTableRowMessage.EnteredRow())
			.on('mouseleave', SessionTableRowMessage.LeftRow())
			.on('click', SessionTableRowMessage.ClickedRow())
			.children(
				// Status (hidden in drafts view)
				!props.isDraftsView && statusCell,
				// Title (with inline editing)
				titleCell,
				// Labels (hidden in drafts view)
				!props.isDraftsView && labelsCell,
				// Task (hidden when viewing a specific task)
				!props.hideTaskColumn && taskCell,
				// Created By
				props.showCreatedBy && createdByCell(h, session, props.orgMembers),
				// Working Directory
				!props.compactMode && workingDirectoryCell,
				// Last Activity
				!props.compactMode && lastActivityCell,
				// Action Menu
				!props.hideActionMenu && actionMenuCell,
			)
	},
})

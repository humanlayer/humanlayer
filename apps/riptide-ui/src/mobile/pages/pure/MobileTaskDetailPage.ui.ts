import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import type { SessionLabel } from '@humanlayer/ui/components/session-label-badge.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Plus } from 'lucide'

import type { SessionStatus } from '@/components/session-table/types'
import type { MobileBreadcrumbDetail } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import { MobileBreadcrumb } from '@/mobile/components/pure/MobileBreadcrumb.ui'
import { MobileSessionRow } from '@/mobile/components/pure/MobileSessionRow.ui'
import {
	MobileWorkspaceSetupSummary,
	type MobileWorkspaceSetupSummaryProps,
} from '@/mobile/components/pure/MobileWorkspaceSetupSummary.ui'
import { MobileAppLayout } from '@/mobile/layouts/MobileAppLayout.ui'

export interface MobileTaskDetailSession {
	sessionId: string
	title: string
	status?: SessionStatus
	label?: SessionLabel
	createdAt?: string
	archived?: boolean
}

// Mobile task detail page: layout + breadcrumb + scrollable session rows + new session button. `artifactTrigger` goes in the
// breadcrumb's right slot, `artifactSheet` at the root, and `children` between the breadcrumb and the setup summary.
// Draw it as `MobileTaskDetailPage(h, { taskId, taskName, sessions, onBack: ClickedBack(), onSessionClick: (id) => ClickedSession({ id }), onNewSession: ClickedNewSession() })`.
export const MobileTaskDetailPage = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly taskId: string
		readonly taskName: string
		readonly headerDetails?: ReadonlyArray<MobileBreadcrumbDetail> | undefined
		readonly sessions: ReadonlyArray<MobileTaskDetailSession>
		readonly workspaceSetup?: MobileWorkspaceSetupSummaryProps | undefined
		readonly children?: View.Children<Msg, never> | undefined
		readonly onBack: Msg
		readonly onSessionClick: (sessionId: string) => Msg
		readonly onNewSession: Msg
		/** Interleaved artifact controller slots (trigger in the header, sheet at root). */
		readonly artifactTrigger?: View.Children<Msg, never> | undefined
		readonly artifactSheet?: View.Children<Msg, never> | undefined
	},
) => {
	const { sessions, workspaceSetup, onNewSession } = input
	const children = input.children ?? []
	const artifactSheet = input.artifactSheet ?? []
	const newSessionButton = (class_?: string) =>
		Button(h, { size: 'sm', class: class_ })
			.on('click', onNewSession)
			.children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4 mr-1' }), 'New Session')

	return MobileAppLayout(h, {
		slots: {
			children: [
				MobileBreadcrumb(h, {
					key: input.taskId,
					props: {
						title: input.taskName,
						details: input.headerDetails,
						showBackButton: true,
						hasRightElement: input.artifactTrigger !== undefined,
					},
					onEmit: { RequestedBack: () => input.onBack },
					slots: { rightElement: input.artifactTrigger ?? [] },
				}),
				...children,
				workspaceSetup && MobileWorkspaceSetupSummary(h, workspaceSetup),
				h.div.class('flex-1 overflow-y-auto overscroll-contain').children(
					sessions.length === 0
						? h.div
								.class('flex flex-col items-center justify-center h-full px-6 text-center gap-4')
								.children(
									h.p.class('text-sm text-muted-foreground').children('No sessions yet.'),
									newSessionButton(),
								)
						: h.div.class('divide-y divide-border').children(
								sessions.map((session) =>
									MobileSessionRow(h, {
										title: session.title,
										status: session.status,
										label: session.label,
										createdAt: session.createdAt,
										archived: session.archived,
									})
										.key(session.sessionId)
										.on('click', input.onSessionClick(session.sessionId)),
								),
							),
				),
				sessions.length > 0 &&
					h.div.class('shrink-0 px-4 py-3 border-t border-border').children(newSessionButton('w-full')),
				...artifactSheet,
			],
		},
	})
}

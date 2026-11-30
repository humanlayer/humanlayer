import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SidebarSectionHeader } from '@humanlayer/ui/components/sidebar/SidebarSectionHeader.ui'
import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ChevronRight } from 'lucide'

import { WiredSessionRow } from '@/components/sidebar-task-tree/WiredSessionRow.ui'

import type { SidebarProject } from './derive-project-sidebar'
import { ProjectHeading, ProjectName } from './ProjectSidebarGroup.ui'

// `useId()`: the sidebar exists once, so a fixed id is unique.
const EMPTY_PROJECTS_ID = 'project-sidebar-empty-projects'

const EmptyProjectsSectionMessage = UiSchema.TaggedEnum({ ClickedToggleEmptyProjects: {} })

// The collapsible list of projects with no tasks. It draws nothing while there are none, but stays mounted, so the
// open state survives the list emptying out, as the parent's `useState` did.
const EmptyProjectsSection = Html.component({
	name: 'EmptyProjectsSection',
	props: Schema.Struct({ emptyProjects: Schema.Array(opaque<SidebarProject>()) }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: EmptyProjectsSectionMessage,
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: { ClickedToggleEmptyProjects: ($) => $.evolve({ open: !$.model.open }) },
	view: (h, model) => {
		const { emptyProjects } = h.props
		if (emptyProjects.length === 0) {
			return h.text('')
		}
		return h.section.class('mt-4').children(
			h.button
				.attrs({
					type: 'button',
					'aria-expanded': String(model.open),
					'aria-controls': EMPTY_PROJECTS_ID,
				})
				.class(
					'flex w-full items-center gap-1 px-2 py-2 text-left text-xs font-medium text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring',
				)
				.on('click', EmptyProjectsSectionMessage.ClickedToggleEmptyProjects())
				.children(
					Icon(h, 'ChevronRight', ChevronRight, {
						class: model.open
							? 'size-3 shrink-0 transition-transform rotate-90'
							: 'size-3 shrink-0 transition-transform',
					}),
					'Empty projects',
				),
			h.div
				.attrs({ id: EMPTY_PROJECTS_ID, hidden: model.open ? undefined : '' })
				.class('pl-4')
				.children(
					emptyProjects.map((project) =>
						ProjectHeading(h, {
							key: project.id,
							props: { project },
							slots: {
								children: [
									h.span.attr('aria-hidden', 'true').class('size-3 shrink-0'),
									h.span.class('min-w-0 py-1.5').children(ProjectName(h, { name: project.name })),
								],
							},
						}),
					),
				),
		)
	},
})

/**
 * The sections after the project groups: the standalone sessions, then the collapsible empty projects. React drew a
 * fragment, so this returns the two siblings for the caller to spread into `.children(...)`:
 * `parent.children(ProjectSidebarExtras(h, { standaloneSessions, emptyProjects }))`. These sections never take part in
 * populated-project drag ordering.
 */
export const ProjectSidebarExtras = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly standaloneSessions: ReadonlyArray<SidebarSession>
		readonly emptyProjects: ReadonlyArray<SidebarProject>
	},
) => [
	input.standaloneSessions.length > 0
		? h.section
				.class('mt-4')
				.children(
					SidebarSectionHeader(h, { icon: 'standalone', label: 'Standalone Sessions' }),
					h.ul.children(
						input.standaloneSessions.map((session) =>
							WiredSessionRow(h, { key: session.id, props: { session, projectTree: true } }),
						),
					),
				)
		: null,
	EmptyProjectsSection(h, { props: { emptyProjects: input.emptyProjects } }),
]

/**
 * The notice above the project list while it loads or fails. Draw it as
 * `ProjectSidebarReadNotice(h, { error, ready, projectsPending, workspaceError, retry: () => msg })`: it returns
 * `null` when there is nothing to say.
 */
export const ProjectSidebarReadNotice = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly error: boolean
		readonly ready: boolean
		readonly projectsPending: boolean
		readonly workspaceError: boolean
		readonly retry: NoInfer<Msg>
	},
) => {
	const retry = h.button.attr('type', 'button').on('click', input.retry).children('Retry')
	if (input.error) {
		return h.div
			.attr('role', 'alert')
			.class('p-3 text-xs')
			.children('Tasks or projects could not be loaded.', ' ', retry)
	}
	if (input.workspaceError) {
		return h.div
			.attr('role', 'alert')
			.class('p-2 text-xs')
			.children('Some project details could not be loaded. Tasks remain visible.', ' ', retry)
	}
	if (!input.ready) {
		return h.p.attr('role', 'status').class('p-3 text-xs').children('Loading tasks and projects…')
	}
	if (input.projectsPending) {
		return h.p.attr('role', 'status').class('p-2 text-xs').children('Loading projects…')
	}
	return null
}

import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema } from 'effect'
import { ChevronRight, FolderTree, GitBranch, GripVertical, Plus } from 'lucide'

import { WiredTaskRow } from '@/components/sidebar-task-tree/WiredTaskRow.ui'
import { navigate } from '@/effect-ui/router.ui'
import type { CommandPaletteAction } from '@/hooks/stores/commandPaletteStore'
import type { ProjectSidebarStore } from '@/hooks/stores/projectSidebarStore'

import type { ProjectSidebarGroup as Group, SidebarProject } from './derive-project-sidebar'

export const DRAG_TYPE = 'application/x-humanlayer-project-sidebar'

type PaletteIcon = NonNullable<CommandPaletteAction['icon']>

interface DragItem {
	readonly group: null
	readonly id: string
}

// `readDrag`: the dragged item, or null when the data is not one of ours.
const parseDragItem = (data: string): DragItem | null => {
	try {
		const item: unknown = JSON.parse(data)
		if (typeof item !== 'object' || item === null) {
			return null
		}
		const id: unknown = Reflect.get(item, 'id')
		const group: unknown = Reflect.get(item, 'group')
		return typeof id === 'string' && group === null ? { group: null, id } : null
	} catch {
		return null
	}
}

const ReorderRowMessage = UiSchema.TaggedEnum({
	EnteredReorderRow: {},
	LeftReorderRow: {},
	DroppedOnReorderRow: { data: Schema.String },
})

const MoveReorderRow = Command.make(
	'app/project-sidebar/MoveReorderRow',
	{
		args: {
			store: opaque<ProjectSidebarStore>(),
			ids: Schema.Array(Schema.String),
			itemId: Schema.String,
			targetId: Schema.String,
		},
	},
	({ store, ids, itemId, targetId }) =>
		Effect.sync(() => store.getState().move(null, [...ids], itemId, targetId)).pipe(Effect.as(Component.noop)),
)

// `setDragImage(row, ...)` of the handle's `dragstart`: the whole row is the drag image, not the handle. The handle sits in
// the row's end cell, two levels below the row.
const SetRowDragImage = Mount.makeStream('app/project-sidebar/SetRowDragImage', {}, (handle: HTMLElement) =>
	heldStream({
		hold: () => {
			const onDragStart = (event: DragEvent) => {
				const row = handle.parentElement?.parentElement
				if (!row || !event.dataTransfer) {
					return
				}
				const bounds = row.getBoundingClientRect()
				event.dataTransfer.setDragImage(row, event.clientX - bounds.left, event.clientY - bounds.top)
			}
			handle.addEventListener('dragstart', onDragStart)
			return () => handle.removeEventListener('dragstart', onDragStart)
		},
	}),
)

/**
 * A project row that can be dragged to another's place. Draw it as
 * `ReorderRow(h, { props: { group: null, id, name, ids, store }, slots: { children } })`. The hover ring is the Model's: a drag over
 * the row sets `data-drag-over`, and the drag leaving, dropping or ending clears it.
 */
export const ReorderRow = Html.component({
	name: 'ReorderRow',
	props: Schema.Struct({
		group: Schema.Null,
		id: Schema.String,
		name: Schema.String,
		ids: Schema.Array(Schema.String),
		store: opaque<ProjectSidebarStore>(),
	}),
	model: Schema.Struct({ dragOver: Schema.Boolean }),
	message: ReorderRowMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({ dragOver: false }),
	update: {
		EnteredReorderRow: ($) => $.evolve({ dragOver: true }),
		LeftReorderRow: ($) => $.evolve({ dragOver: false }),
		DroppedOnReorderRow: ($, { data }) => {
			const cleared = $.evolve({ dragOver: false })
			const item = parseDragItem(data)
			const { id, ids, store } = $.props
			if (item !== null && item.id !== id && ids.includes(item.id)) {
				return cleared.run(MoveReorderRow.make({ store, ids, itemId: item.id, targetId: id }))
			}
			return cleared
		},
	},
	view: (h, model) => {
		const { id, name } = h.props
		return h.div
			.class(
				'group/reorder-row flex min-w-0 items-center hover:bg-sidebar-accent data-[drag-over]:ring-1 data-[drag-over]:ring-sidebar-ring border-r-2 border-r-transparent',
			)
			.attr('data-drag-over', model.dragOver ? '' : undefined)
			.dropTarget({ accepts: [DRAG_TYPE], dropEffect: 'move' })
			.on('drop', ({ data }) => ReorderRowMessage.DroppedOnReorderRow({ data: data[DRAG_TYPE] ?? '' }))
			.on('dragenter', ReorderRowMessage.EnteredReorderRow())
			.on('dragleave', ReorderRowMessage.LeftReorderRow())
			.children(
				h.div.class('min-w-0 flex-1').children(h.slots.children),
				h.div.class('flex shrink-0 items-center py-1 text-muted-foreground').children(
					h.button
						.attrs({ type: 'button', 'aria-label': `Drag ${name}` })
						.draggable({ [DRAG_TYPE]: JSON.stringify({ group: null, id }) }, { effectAllowed: 'move' })
						.class('cursor-grab p-0.5')
						.onMount(SetRowDragImage())
						.children(Icon(h, 'GripVertical', GripVertical, { class: 'size-3' })),
				),
			)
	},
})

const ProjectHeadingMessage = UiSchema.TaggedEnum({ ClickedCreateTask: {} })

const CreateTaskInProject = Command.make(
	'app/project-sidebar/CreateTaskInProject',
	{ args: { projectId: Schema.String } },
	({ projectId }) => navigate({ to: '/tasks/new', search: { projectId } }).pipe(Effect.as(Component.noop)),
)

/**
 * A project's heading line: what the caller puts in it, then the archived label or the button that creates a task in the
 * project. Draw it as `ProjectHeading(h, { props: { project? }, slots: { children } })`.
 */
export const ProjectHeading = Html.component({
	name: 'ProjectHeading',
	props: Schema.Struct({ project: Schema.optional(opaque<SidebarProject>()) }),
	model: Schema.Struct({}),
	message: ProjectHeadingMessage,
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedCreateTask: ($) => {
			const { project } = $.props
			return project ? $.run(CreateTaskInProject.make({ projectId: project.id })) : $.model
		},
	},
	view: (h) => {
		const { project } = h.props
		return h.div.class('group/project-row flex min-w-0 items-center gap-1 px-2 hover:bg-sidebar-accent').children(
			h.slots.children,
			project?.archived
				? h.span
						.class('ml-auto text-[10px]')
						.attr(
							'title',
							'New tasks cannot be created from an archived project. Existing tasks and sessions remain accessible.',
						)
						.children('Archived')
				: project
					? Tooltip(h, {
							key: 'create-task',
							props: { side: 'right' },
							view: (tooltip) =>
								TooltipTrigger(
									tooltip,
									Button(h, {
										variant: 'ghost',
										size: 'icon',
										class: 'ml-auto size-6 text-muted-foreground hover:text-accent',
									})
										.attr('aria-label', `Create task in ${project.name}`)
										.on('click', ProjectHeadingMessage.ClickedCreateTask()),
								).children(
									Icon(h, 'Plus', Plus, { class: 'size-3' }),
									TooltipContent(h, tooltip, { children: [`Create task in ${project.name}`] }),
								),
						})
					: null,
		)
	},
})

/** The project's name, with the folder icon when it is a project. */
export const ProjectName = <Msg>(h: Html.H<Msg>, input: { readonly name: string; readonly isProject?: boolean }) =>
	h.span
		.class('flex min-w-0 items-center gap-1 text-sm font-normal text-sidebar-foreground')
		.children(
			input.isProject === false
				? null
				: Icon(h, 'FolderTree', FolderTree, { class: 'size-3 shrink-0 text-muted-foreground' }),
			h.span.class('truncate').children(input.name),
		)

const ProjectSidebarGroupMessage = UiSchema.TaggedEnum({ ClickedToggleProjectGroup: {} })

export const ProjectSidebarGroupEvents = UiSchema.TaggedEnum({ RequestedToggle: {} })

/**
 * One project (or the "Other" group) of the project sidebar, with its tasks while it is open. Draw it as
 * `ProjectSidebarGroup(h, { key: group.id, props: { group, store, open, projectIds, paletteIcon?, sessionPaletteIcon? }, onEmit: { RequestedToggle: () => msg } })`.
 * `paletteIcon` and `sessionPaletteIcon` are the React icon components the task rows give their archive palette actions.
 */
export const ProjectSidebarGroup = Html.component({
	name: 'ProjectSidebarGroup',
	props: Schema.Struct({
		group: opaque<Group>(),
		store: opaque<ProjectSidebarStore>(),
		open: Schema.Boolean,
		projectIds: Schema.Array(Schema.String),
		paletteIcon: Schema.optional(opaque<PaletteIcon>()),
		sessionPaletteIcon: Schema.optional(opaque<PaletteIcon>()),
	}),
	model: Schema.Struct({}),
	message: ProjectSidebarGroupMessage,
	events: ProjectSidebarGroupEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedToggleProjectGroup: ($) => $.emit(ProjectSidebarGroupEvents.RequestedToggle()),
	},
	view: (h) => {
		const { group, store, open, projectIds, paletteIcon, sessionPaletteIcon } = h.props
		const isProject = Boolean(group.project)
		const heading = ProjectHeading(h, {
			key: 'heading',
			props: { project: group.project },
			slots: {
				children:
					group.tasks.length === 0
						? h.span
								.class('flex min-w-0 flex-1 items-center gap-1 py-1.5')
								.children(
									h.span.attr('aria-hidden', 'true').class('size-3 shrink-0'),
									ProjectName(h, { name: group.name, isProject }),
								)
						: h.button
								.attrs({ type: 'button', 'aria-label': group.name, 'aria-expanded': String(open) })
								.class(
									'flex min-w-0 flex-1 items-center gap-1 self-stretch py-1.5 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring',
								)
								.on('click', ProjectSidebarGroupMessage.ClickedToggleProjectGroup())
								.children(
									Icon(h, 'ChevronRight', ChevronRight, {
										class: open
											? 'size-3 shrink-0 text-muted-foreground transition-transform group-hover/project-row:text-sidebar-foreground rotate-90'
											: 'size-3 shrink-0 text-muted-foreground transition-transform group-hover/project-row:text-sidebar-foreground ',
									}),
									ProjectName(h, { name: group.name, isProject }),
								),
			},
		})
		return h.section.attr('aria-label', group.name).children(
			group.project
				? ReorderRow(h, {
						key: 'reorder',
						props: { group: null, id: group.id, name: group.name, ids: projectIds, store },
						slots: { children: heading },
					})
				: heading,
			open
				? h.ul.children(
						group.tasks.map((task) =>
							WiredTaskRow(h, {
								key: task.id,
								props: {
									task,
									projectTree: true,
									allSessionIds: task.allSessionIds,
									hasLeadingIcon: true,
									paletteIcon,
									sessionPaletteIcon,
								},
								slots: {
									leadingIcon: Icon(h, 'GitBranch', GitBranch, {
										class: 'size-3 shrink-0 text-muted-foreground',
									}),
								},
							}),
						),
					)
				: null,
		)
	},
})

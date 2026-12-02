import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RepositorySourceSelections } from '@humanlayer/schemas/zod/project-workspace'
import { RadioGroup, RadioGroupItem, RadioGroupRoot } from '@humanlayer/ui/components/radio-group.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema } from 'effect'
import { FolderGit2, LoaderCircle } from 'lucide'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { repositorySourceSummary } from '@/lib/repository-sources'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'
import {
	type LauncherProjectLaunchProjection,
	type LauncherProjectReadState,
	projectProjectLaunch,
	resolveProjectDefaultRepository,
} from '@/modules/launcher-v3/launcher-v3-project'

type ReadyProjectState = Extract<LauncherProjectReadState, { status: 'ready' }>

export function projectReadState(
	enabled: boolean,
	data: { project: ReadyProjectState['project']; location: ReadyProjectState['location'] } | undefined,
	error: Error | null,
): LauncherProjectReadState {
	if (!enabled) return { status: 'error', message: 'Projects V2 is disabled in Experiments.' }
	if (error) return { status: 'error', message: error.message }
	if (data) return { status: 'ready', project: data.project, location: data.location }
	return { status: 'loading' }
}

// What the project resolution returns, and the pieces it was made of.
export interface LauncherV3Project {
	readonly projectId: LauncherV3FormValues['projectId']
	readonly hostId: LauncherV3FormValues['hostId']
	readonly readState: LauncherProjectReadState
	readonly sourceSummary: string
	readonly projection: LauncherProjectLaunchProjection
	readonly projectForTaskSlug: (taskSlug: string) => LauncherProjectLaunchProjection
}

// The hook's `useSettingsStore((state) => state.projectsV2Enabled)`.
//   Subscription.make('projects-v2-enabled', launcherV3ProjectsV2EnabledStream().pipe(Stream.map(toMessage)))
export const launcherV3ProjectsV2EnabledStream = () =>
	zustandStream(useSettingsStore, (state) => state.projectsV2Enabled)

const isSelected = (input: {
	readonly enabled: boolean
	readonly projectId: string | null
	readonly hostId: string | null
}) => input.enabled && Boolean(input.projectId) && Boolean(input.hostId)

// The hook's `useQuery(api.projects.v2.get.queryOptions(...))` as a Stream of its result (hold `data` and `error`).
//   Subscription.make('project', [projectId, hostId, enabled], ([projectId, hostId, enabled]) =>
//     launcherV3ProjectQueryStream({ projectId, hostId, enabled }).pipe(Stream.map(toMessage)))
export const launcherV3ProjectQueryStream = (input: {
	readonly projectId: string | null
	readonly hostId: string | null
	readonly enabled: boolean
}) =>
	apiQueryStream((api) => ({
		...api.queryClient.projects.v2.get.queryOptions({
			input: { projectId: input.projectId ?? '', hostId: input.hostId ?? undefined },
		}),
		enabled: isSelected(input),
	}))

// The hook's `useQuery(api.projects.v2.repositorySources.get.queryOptions(...))` as a Stream of its result (hold `data`).
export const launcherV3ProjectSourcesStream = (input: {
	readonly projectId: string | null
	readonly hostId: string | null
	readonly enabled: boolean
}) =>
	apiQueryStream((api) => ({
		...api.queryClient.projects.v2.repositorySources.get.queryOptions({
			input: { projectId: input.projectId ?? '', hostId: input.hostId ?? '' },
		}),
		enabled: isSelected(input),
	}))

type ProjectData = Parameters<typeof projectReadState>[1]

// What the hook read: the form's values (`useWatch`), the settings flag and the two query results.
export interface LauncherV3ProjectInput {
	readonly projectId: LauncherV3FormValues['projectId']
	readonly hostId: LauncherV3FormValues['hostId']
	readonly slug: LauncherV3FormValues['slug']
	readonly defaultRepositoryIdentity: LauncherV3FormValues['projectDefaultRepositoryIdentity']
	readonly enabled: boolean
	/** `data` and `error` of the project query. */
	readonly project: { readonly data: ProjectData; readonly error: Error | null }
	/** `data?.sources` of the repository sources query. */
	readonly sources: RepositorySourceSelections | undefined
}

// The rest of `useLauncherV3Project`: pure, so call it in `view` or `update`.
export const resolveLauncherV3Project = (input: LauncherV3ProjectInput): LauncherV3Project => {
	const { projectId, hostId, slug, defaultRepositoryIdentity } = input
	// A restored draft may still name a project after the flag is turned off;
	// surface that as a blocker instead of loading forever.
	const readState: LauncherProjectReadState = projectReadState(input.enabled, input.project.data, input.project.error)
	const projectForTaskSlug = (taskSlug: string) =>
		projectProjectLaunch({
			projectId,
			readState,
			defaultRepositoryIdentity,
			taskSlug,
		})
	return {
		projectId,
		hostId,
		readState,
		sourceSummary: repositorySourceSummary(input.sources),
		projection: projectForTaskSlug(slug),
		projectForTaskSlug,
	}
}

export const LauncherProjectDrawerProps = Schema.Struct({
	project: opaque<LauncherV3Project>(),
	// The form's `projectDefaultRepositoryIdentity` value.
	defaultRepository: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

const LauncherProjectDrawerMessage = UiSchema.TaggedEnum({
	PickedDefaultRepository: { value: Schema.String },
})

// `onValueChange={defaultRepository.onChange}`.
export const LauncherProjectDrawerEvents = UiSchema.TaggedEnum({
	PickedDefaultRepository: { repositoryIdentity: Schema.String },
})

/**
 * Repository summary and default-repository choice for the selected project.
 * Call: `LauncherProjectDrawerWired(h, { props: { project, defaultRepository, disabled }, onEmit: { PickedDefaultRepository: ({ repositoryIdentity }) => msg } })`.
 */
export const LauncherProjectDrawerWired = Html.component({
	name: 'LauncherProjectDrawerWired',
	props: LauncherProjectDrawerProps,
	model: Schema.Struct({}),
	message: LauncherProjectDrawerMessage,
	events: LauncherProjectDrawerEvents,
}).make({
	init: () => ({}),
	update: {
		PickedDefaultRepository: ($, { value }) =>
			$.emit(LauncherProjectDrawerEvents.PickedDefaultRepository({ repositoryIdentity: value })),
	},
	view: (h) => {
		const { project, defaultRepository, disabled } = h.props
		if (!project.projectId) {
			return h.text('')
		}
		if (project.readState.status === 'loading') {
			return h.div
				.class('mt-2 flex items-center gap-2 text-xs text-muted-foreground')
				.attr('role', 'status')
				.children(Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3 animate-spin' }), 'Loading project...')
		}
		if (project.readState.status === 'error') {
			return h.div
				.class(
					'mt-2 border-l-2 border-[var(--terminal-warning)] bg-[var(--terminal-warning)]/5 px-3 py-2 font-mono text-xs text-[var(--terminal-warning)]',
				)
				.attr('role', 'alert')
				.children('Project could not be loaded. ', project.readState.message)
		}
		const { project: recipe, location } = project.readState
		const selectedDefault = resolveProjectDefaultRepository(recipe, defaultRepository)
		const names = recipe.repositories.map((repository) => repository.repositoryIdentity.split('/').at(-1))
		const hasSeveral = recipe.repositories.length > 1
		return h.section
			.class('mt-2 border border-border/60 bg-foreground/5 font-mono text-xs')
			.attr('aria-label', 'Project workspace')
			.children(
				h.div
					.class('flex items-center justify-between gap-3 p-3 text-muted-foreground')
					.children(
						h.span
							.class('flex min-w-0 flex-1 items-baseline gap-2')
							.children(
								h.span.class('shrink-0').children('Project'),
								h.span
									.class('truncate text-foreground')
									.attr('title', recipe.name)
									.children(recipe.name),
								h.span.class('truncate').attr('title', names.join(', ')).children(names.join(', ')),
							),
						hasSeveral
							? h.span
									.class('shrink-0 uppercase tracking-wider')
									.children('Sessions launch here by default')
							: null,
					),
				hasSeveral
					? RadioGroup(h, {
							props: {
								value: selectedDefault ?? '',
								items: recipe.repositories.map((repository) => ({
									value: repository.repositoryIdentity,
									disabled,
								})),
							},
							onEmit: {
								Picked: ({ value }) => LauncherProjectDrawerMessage.PickedDefaultRepository({ value }),
							},
							view: (radioGroup) =>
								RadioGroupRoot(h, radioGroup, {
									class: 'block divide-y divide-border/40 border-t border-border/40 px-3',
								}).children(
									recipe.repositories.map((repository) => {
										const radioId = `launcher-v3-project-default-${repository.repositoryIdentity}`
										const path = location?.repositoryPaths[repository.repositoryIdentity]
										return h.label
											.key(repository.repositoryIdentity)
											.attr('for', radioId)
											.class('flex cursor-pointer items-center gap-3 py-2.5 hover:bg-muted/30')
											.children(
												Icon(h, 'FolderGit2', FolderGit2, {
													class: 'size-3.5 shrink-0 text-[var(--terminal-accent)]',
												}),
												h.span
													.class('min-w-0 flex-1 truncate')
													.attr('title', path ?? repository.repositoryIdentity)
													.children(
														repository.description ?? repository.repositoryIdentity,
														' ',
														path
															? h.span.class('text-muted-foreground').children(path)
															: null,
													),
												RadioGroupItem(h, radioGroup, {
													id: radioId,
													value: repository.repositoryIdentity,
												}),
											)
									}),
								),
						})
					: null,
				h.p.class('border-t border-border/40 px-3 py-2 text-muted-foreground').children(project.sourceSummary),
				project.projection.kind === 'blocked'
					? h.p
							.class('px-3 pb-3 text-[var(--terminal-warning)]')
							.attr('role', 'alert')
							.children(project.projection.reason.message)
					: null,
			)
	},
})

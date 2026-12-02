import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { buildCreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import { hasBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import type { ExistingTaskDraft } from '@/components/NewTaskFormV2.shared'
import { TaskCreationDesktopExperience } from '@/components/TaskCreationDesktopExperience.ui'
import { RouterBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { isDesktop } from '@/lib/utils'
import { WiredMobileNewTaskPage } from '@/mobile/pages/wired/WiredMobileNewTaskPage.ui'

const PERMISSIONS_MODES = ['default', 'accept_edits', 'auto', 'bypass'] as const
const WORKFLOWS = ['outline_only', 'prd_tdd', 'oneshot', 'freeform'] as const

// The route's `validateSearch` result. The router has already parsed it, so each field is narrowed, never coerced.
const NewTaskSearch = Schema.Struct({
	name: Schema.optional(Schema.String),
	slug: Schema.optional(Schema.String),
	prompt: Schema.optional(Schema.String),
	model: Schema.optional(Schema.String),
	permissionsMode: Schema.optional(Schema.Literals(PERMISSIONS_MODES)),
	workflow: Schema.optional(Schema.Literals(WORKFLOWS)),
	showWorkflow: Schema.optional(Schema.Boolean),
	projectId: Schema.optional(Schema.String),
	draftId: Schema.optional(Schema.String),
})
type NewTaskSearch = typeof NewTaskSearch.Type

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const booleanOrUndefined = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined)

const oneOf = <const A extends ReadonlyArray<string>>(values: A, value: unknown): A[number] | undefined =>
	values.find((candidate) => candidate === value)

const searchOf = (raw: Readonly<Record<string, unknown>>): NewTaskSearch => ({
	name: stringOrUndefined(raw.name),
	slug: stringOrUndefined(raw.slug),
	prompt: stringOrUndefined(raw.prompt),
	model: stringOrUndefined(raw.model),
	permissionsMode: oneOf(PERMISSIONS_MODES, raw.permissionsMode),
	workflow: oneOf(WORKFLOWS, raw.workflow),
	showWorkflow: booleanOrUndefined(raw.showWorkflow),
	projectId: stringOrUndefined(raw.projectId),
	draftId: stringOrUndefined(raw.draftId),
})

// The first render reads the router as `Route.useSearch()` did; before the bridge is published nothing is known.
const initialSearch = (): NewTaskSearch => (hasBridge(RouterBridge) ? searchOf(readRouter().state.location.search) : {})

// The draft being edited: disabled without a `draftId`, as the hook's `undefined` query was.
const draftStream = (draftId: string | undefined) =>
	syncLiveQueryStream((q, { tasksCollection }) => {
		if (!draftId) {
			return undefined
		}
		return q
			.from({ tasks: tasksCollection })
			.where(({ tasks }) => eq(tasks.id, draftId))
			.select(({ tasks }) => ({
				id: tasks.id,
				name: tasks.name,
				slug: tasks.slug,
				default_working_directory: tasks.default_working_directory,
				ticket_id: tasks.ticket_id,
				ticket_description: tasks.ticket_description,
				ticket_provider: tasks.ticket_provider,
				github_connection_id: tasks.github_connection_id,
				ticket_repository_id: tasks.ticket_repository_id,
				ticket_repository_full_name: tasks.ticket_repository_full_name,
				is_draft: tasks.is_draft,
				updated_at: tasks.updated_at,
			}))
	})

type DraftRead = Stream.Success<ReturnType<typeof draftStream>>

const noDraft = (): DraftRead => noLiveQueryRead()

const NewTaskPageMessage = UiSchema.TaggedEnum({
	ChangedSearch: { search: NewTaskSearch },
	ChangedIsMobile: { isMobile: Schema.Boolean },
	ChangedProjectsV2Enabled: { projectsV2Enabled: Schema.Boolean },
	ChangedDraft: { draft: opaque<DraftRead>() },
})

/**
 * The page of `/_app/tasks/new`: the desktop launcher, or the mobile form when projects are not in use on a narrow
 * screen. It reads the route's search params from the router, so draw it where the router bridge is published:
 * `NewTaskPage(h, { props: {} })`. It draws nothing while a `draftId` draft is loading, and re-keys the page when the
 * draft, workflow or project changes, as the React route did.
 */
export const NewTaskPage = Html.component({
	name: 'NewTaskPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		search: NewTaskSearch,
		isMobile: Schema.Boolean,
		projectsV2Enabled: Schema.Boolean,
		draft: opaque<DraftRead>(),
	}),
	message: NewTaskPageMessage,
	restore: false,
}).make({
	init: () => ({
		search: initialSearch(),
		isMobile: readIsMobileNow(),
		projectsV2Enabled: useSettingsStore.getState().projectsV2Enabled,
		draft: noDraft(),
	}),
	update: {
		ChangedSearch: ($, { search }) =>
			// A draft of another id must not reach the new page while its own is loading.
			search.draftId === $.model.search.draftId ? $.evolve({ search }) : $.evolve({ search, draft: noDraft() }),
		ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
		ChangedProjectsV2Enabled: ($, { projectsV2Enabled }) => $.evolve({ projectsV2Enabled }),
		ChangedDraft: ($, { draft }) => $.evolve({ draft }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'search',
			routerStateStream((state): Readonly<Record<string, unknown>> => state.location.search).pipe(
				Stream.map((raw) => NewTaskPageMessage.ChangedSearch({ search: searchOf(raw) })),
			),
		),
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(Stream.map((isMobile) => NewTaskPageMessage.ChangedIsMobile({ isMobile }))),
		),
		Subscription.make(
			'projects-v2',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((projectsV2Enabled) => NewTaskPageMessage.ChangedProjectsV2Enabled({ projectsV2Enabled })),
			),
		),
		Subscription.make('draft', [model.search.draftId ?? null], ([draftId]) =>
			draftStream(draftId ?? undefined).pipe(Stream.map((draft) => NewTaskPageMessage.ChangedDraft({ draft }))),
		),
	],
	view: (h, model) => {
		const {
			name,
			slug,
			prompt,
			model: agentModel,
			permissionsMode,
			workflow,
			showWorkflow,
			projectId,
			draftId,
		} = model.search
		const forceLauncherV3 =
			model.projectsV2Enabled || projectId !== undefined || (isDesktop() && workflow !== undefined)
		const useMobileForm = !forceLauncherV3 && model.isMobile
		const createdWithExperimentFlags = buildCreatedWithExperimentFlags({
			assigned_group: 'v3_composer',
			actual_form: useMobileForm ? 'v2_form_mobile' : 'v3_composer',
		})
		const row = model.draft.data?.[0]
		const existingDraft: ExistingTaskDraft | undefined = row?.id === draftId ? row : undefined

		// Don't render the form until the draft is loaded, so its default values hold the draft on the first render.
		if (draftId && !existingDraft) {
			return h.text('')
		}
		const key = `${draftId ?? 'new'}-${workflow ?? 'default'}-${projectId ?? 'no-project'}`

		if (useMobileForm) {
			return WiredMobileNewTaskPage(h, {
				key,
				props: {
					initialName: name,
					initialSlug: slug,
					initialWorkflow: workflow,
					draftId,
					existingDraft,
					createdWithExperimentFlags,
				},
			})
		}
		return TaskCreationDesktopExperience(h, {
			key,
			props: {
				createdWithExperimentFlags,
				name,
				slug,
				prompt,
				model: agentModel,
				permissionsMode,
				initialWorkflow: workflow,
				showWorkflow,
				initialProjectId: projectId,
				draftId,
				existingDraft,
			},
		})
	},
})

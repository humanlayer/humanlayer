import { Command, Component, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@humanlayer/ui/components/dialog.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { ArrowRightLeft, BookOpen, Check, Copy, Download, LogOut, Play } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { env } from '@/env'

import { commonQuestions, featuredVideo, type Guide, INSTALL_TARGETS, philosophyGuides, productGuides } from './install'

const InstallRouteMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	CopiedInstallCommand: {},
	ResetCopied: {},
	ClickedSwitchOrganizations: {},
	ClickedSignOut: {},
})

// The humanlayer-* casks install the app under its real bundle name (HumanLayer*.app), matching the `open` command.
// The legacy riptide-* casks rename the bundle to Riptide*.app on install.
const installCommandOf = () => {
	const { cask, appName } = INSTALL_TARGETS[env.publicEnvironment]
	return `brew trust --tap humanlayer/humanlayer\nbrew install --cask humanlayer/humanlayer/${cask}\nopen /Applications/${appName}.app`
}

const CopyInstallCommand = Command.make(
	'cloud/install/CopyInstallCommand',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.as(InstallRouteMessage.CopiedInstallCommand()),
			// The React handler let a rejected write go unhandled: nothing changes on screen.
			Effect.catch(() => Effect.succeed(Component.noop)),
		),
)

const WaitToResetCopied = Command.make('cloud/install/WaitToResetCopied', { args: {} }, () =>
	Effect.sleep('2 seconds').pipe(Effect.as(InstallRouteMessage.ResetCopied())),
)

const SwitchOrganizations = Command.make('cloud/install/SwitchOrganizations', { args: {} }, () =>
	navigate({ to: '/organizations/select' }).pipe(Effect.as(Component.noop)),
)

const SignOut = Command.make('cloud/install/SignOut', { args: {} }, () =>
	Effect.sync(() => {
		readBridge(AuthBridge).signOut({ returnTo: window.location.origin })
		return Component.noop
	}),
)

// A video guide's lightbox: `view` gets the thumbnail trigger and the dialog, which the caller draws inside the
// element that held the React `<Dialog>`'s trigger, the dialog first (closed, it adds no node).
interface GuideDialogParts<Msg> {
	readonly dialog: ReturnType<typeof VideoPlayer<Msg>>
	readonly trigger: ReturnType<typeof VideoThumbnail<Msg>>
}

type GuideDialogParams<Msg, N> = {
	readonly key: string
	readonly guide: Guide
	readonly view: (parts: GuideDialogParts<Msg>) => N
}

const embedUrlOf = (guide: Guide) =>
	`https://www.youtube-nocookie.com/embed/${guide.videoId}?autoplay=1${guide.start ? `&start=${guide.start}` : ''}`

type DialogView = Parameters<Parameters<typeof Dialog>[1]['view']>[0]

// The dialog's content, from `DialogContent`.
const VideoPlayer = <Msg>(h: Html.H<Msg>, dialog: DialogView, guide: Guide) =>
	DialogContent(h, dialog, {
		class: 'border-0 bg-transparent p-0 shadow-none !w-[95vw] !max-w-[95vw]',
		children: [
			DialogTitle(h, dialog, { class: 'sr-only' }).children(guide.title),
			h.div.class('aspect-video w-full').children(
				h.iframe
					.attrs({
						src: embedUrlOf(guide),
						title: guide.title,
						allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture; web-share',
						allowfullscreen: '',
					})
					.class('h-full w-full border-0'),
			),
		],
	})

// A clickable YouTube-style thumbnail: poster + play glyph (+ optional duration badge) that opens a Dialog lightbox
// with an autoplaying embed.
const VideoThumbnail = <Msg>(h: Html.H<Msg>, dialog: DialogView, guide: Guide) =>
	DialogTrigger(
		dialog,
		h.button
			.attrs({ type: 'button' })
			.class(
				'group relative block aspect-video w-full overflow-hidden rounded-lg border bg-muted transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
			),
	).children(
		guide.poster
			? h.img
					.key('poster')
					.attrs({ src: guide.poster, alt: guide.title, loading: 'lazy' })
					.class('h-full w-full object-cover')
			: h.div.key('poster').class('h-full w-full bg-muted'),
		h.span
			.class(
				'absolute inset-0 flex items-center justify-center bg-background/20 transition-colors group-hover:bg-background/10',
			)
			.children(
				h.span
					.class(
						'flex h-14 w-14 items-center justify-center rounded-full border-2 border-primary bg-background/70',
					)
					.children(Icon(h, 'Play', Play, { class: 'h-6 w-6 fill-primary text-primary' })),
			),
		guide.duration
			? h.span
					.class('absolute bottom-2 right-2 border border-border bg-background/85 px-1.5 py-0.5 text-xs')
					.children(guide.duration)
			: undefined,
	)

// Every lightbox owner is keyed by the guide's link.
const GuideDialog = <Msg, N extends View.Content<Msg>>(h: Html.H<Msg>, params: GuideDialogParams<Msg, N>) =>
	Dialog(h, {
		key: params.key,
		props: {},
		onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
		view: (dialog) =>
			params.view({
				dialog: VideoPlayer(h, dialog, params.guide),
				trigger: VideoThumbnail(h, dialog, params.guide),
			}),
	})

// Grid cell for a video guide: thumbnail on top, title + description below.
const VideoGuideCard = <Msg>(h: Html.H<Msg>, guide: Guide) =>
	GuideDialog(h, {
		key: guide.link,
		guide,
		view: ({ dialog, trigger }) =>
			h.div
				.class('flex flex-col')
				.children(
					dialog,
					trigger,
					h.div
						.class('mt-3')
						.children(
							h.h4.class('font-medium leading-none mb-1.5').children(guide.title),
							h.p.class('text-sm text-muted-foreground').children(guide.description),
						),
				),
	})

// Grid cell for a non-video guide: the original external link card.
const GuideLinkCard = <Msg>(h: Html.H<Msg>, guide: Guide) =>
	h.a
		.key(guide.link)
		.attrs({ href: guide.link, target: '_blank', rel: 'noopener noreferrer' })
		.class('rounded-lg border bg-card p-4 transition-colors hover:bg-muted/50 flex flex-col justify-between')
		.children(
			h.h4.class('font-medium leading-none mb-2').children(guide.title),
			h.p.class('text-sm text-muted-foreground mb-4').children(guide.description),
			h.span.class('text-sm text-primary hover:underline').children(guide.label),
		)

// Render a guide as a video thumbnail if it has a videoId, else a link card.
const renderGuide = <Msg>(h: Html.H<Msg>, guide: Guide) =>
	guide.videoId ? VideoGuideCard(h, guide) : GuideLinkCard(h, guide)

// The /install page: install command, featured tour video and guides.
export const InstallRoute = Html.component({
	name: 'InstallRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ copied: Schema.Boolean }),
	message: InstallRouteMessage,
}).make({
	init: () => ({ copied: false }),
	update: {
		ClickedCopy: ($) => $.evolve({}).run(CopyInstallCommand.make({ text: installCommandOf() })),
		CopiedInstallCommand: ($) => $.evolve({ copied: true }).run(WaitToResetCopied.make({})),
		ResetCopied: ($) => $.evolve({ copied: false }),
		ClickedSwitchOrganizations: ($) => $.evolve({}).run(SwitchOrganizations.make({})),
		ClickedSignOut: ($) => $.evolve({}).run(SignOut.make({})),
	},
	view: (h, model) => {
		const { downloadUrl } = INSTALL_TARGETS[env.publicEnvironment]
		const installCommand = installCommandOf()

		return h.div.class('flex flex-col items-center p-8').children(
			h.div.class('w-full max-w-6xl space-y-6').children(
				// HERO: install command (primary) + featured "how to use it" video, side by side above the fold
				h.div.class('grid gap-6 lg:grid-cols-2').children(
					Card(h).children(
						CardHeader(h, { class: 'p-6' }).children(
							CardTitle(h).children('Install HumanLayer and ship more without slop'),
							CardDescription(h).children(
								'Turn vague ideas into high quality reviewed, shipped code. Run coding agents in parallel on real work - researching, planning, and implementing - while you stay in control by reviewing the artifacts they produce. Install the desktop app to get started.',
							),
						),
						CardContent(h, { class: 'space-y-4 pb-4' }).children(
							h.div
								.class('space-y-3')
								.children(
									h.div.children(
										h.h3.class('font-medium text-foreground').children('Download for macOS'),
										h.p
											.class('text-sm text-muted-foreground')
											.children('Download the latest HumanLayer app for Apple silicon.'),
									),
									Button(h, { element: h.a.attrs({ href: downloadUrl, download: '' }) }).children(
										'Download for Mac',
										Icon(h, 'Download', Download, { class: 'h-4 w-4 ml-2' }),
									),
								),
							h.div.class('space-y-3 pt-2').children(
								h.div.children(
									h.h3.class('font-medium text-foreground').children('Or install with Homebrew'),
									h.p
										.class('text-sm text-muted-foreground')
										.children('Prefer the command line? Use the Homebrew cask.'),
								),
								h.div.class('relative').children(
									h.pre
										.class('overflow-x-auto rounded-lg bg-muted p-4 pr-14 font-mono text-sm')
										.children(h.code.children(installCommand)),
									Button(h, {
										variant: 'outline',
										size: 'icon',
										class: 'absolute right-2 top-2 h-8 w-8',
									})
										.on('click', InstallRouteMessage.ClickedCopy())
										.children(
											model.copied
												? Icon(h, 'Check', Check, { class: 'h-4 w-4' }).key('check')
												: Icon(h, 'Copy', Copy, { class: 'h-4 w-4' }).key('copy'),
										),
								),
							),
							h.div
								.class('text-sm text-muted-foreground')
								.children(
									h.p.class('mb-2').children('After installation:'),
									h.ol
										.class('list-decimal list-inside space-y-1')
										.children(
											h.li.children('Open the HumanLayer application'),
											h.li.children('Sign in with your account'),
											h.li.children('Start using HumanLayer with your organization'),
										),
								),
							h.div.class('rounded-lg bg-accent/10 p-4 text-sm text-muted-foreground').children(
								h.h3.class('font-medium text-foreground mb-2').children('Running on Linux or Windows?'),
								h.p.children(
									"The desktop app is macOS-only today, but you don't need it. Run the daemon anywhere and drive everything from your browser —",
									' ',
									h.a
										.attrs({
											href: 'https://docs.humanlayer.com/guide/remote-daemons',
											target: '_blank',
											rel: 'noopener noreferrer',
										})
										.class('font-medium text-primary hover:underline')
										.children('follow the remote daemon guide'),
									'.',
								),
							),
						),
					),
					Card(h).children(
						CardHeader(h, { class: 'p-6' }).children(
							CardTitle(h).children('Start here'),
							CardDescription(h).children(featuredVideo.description),
						),
						GuideDialog(h, {
							key: 'featured-video',
							guide: featuredVideo,
							view: ({ dialog, trigger }) =>
								CardContent(h, { class: 'flex flex-1 flex-col space-y-4 pb-4' }).children(
									dialog,
									trigger,
									h.a
										.attrs({
											href: 'https://docs.humanlayer.com',
											target: '_blank',
											rel: 'noopener noreferrer',
										})
										.class(
											'flex flex-1 flex-col justify-center rounded-lg bg-accent/10 p-4 transition-colors hover:bg-accent/20',
										)
										.children(
											h.h3
												.class('font-medium text-foreground mb-1 flex items-center gap-2')
												.children(
													Icon(h, 'BookOpen', BookOpen, { class: 'h-4 w-4' }),
													'Read the docs',
												),
											h.p
												.class('text-sm text-muted-foreground')
												.children(
													'Guides, references, and how-tos for setting up HumanLayer and getting the most out of your agents.',
												),
										),
								),
						}),
					),
				),
				// WATCH THE TALKS: product demos as clickable thumbnails
				Card(h).children(
					CardHeader(h, { class: 'pt-6 text-center' }).children(
						CardTitle(h).children('End to end product deep dives'),
						CardDescription(h),
					),
					CardContent(h, { class: 'pb-4' }).children(
						h.div
							.class('grid gap-4 md:grid-cols-2')
							.children(productGuides.map((guide) => renderGuide(h, guide))),
					),
				),
				// OPERATING MODEL & PHILOSOPHY: mixed grid of talks (thumbnails) + reading (links)
				Card(h).children(
					CardHeader(h, { class: 'pt-6 text-center' }).children(
						CardTitle(h).children('The HumanLayer way'),
						CardDescription(h).children('Move fast, seek leverage, own the code.'),
					),
					CardContent(h, { class: 'space-y-4 pb-4' }).children(
						// Blog-shaped reading first: full-width rows, one per line
						h.div
							.class('space-y-4')
							.children(
								philosophyGuides
									.filter((guide) => !guide.videoId)
									.map((guide) => GuideLinkCard(h, guide)),
							),
						// Then the talks: two video thumbnails side by side
						h.div
							.class('grid gap-4 md:grid-cols-2')
							.children(
								philosophyGuides
									.filter((guide) => guide.videoId)
									.map((guide) => VideoGuideCard(h, guide)),
							),
					),
				),
				// GET ORIENTED: first-task tips
				Card(h).children(
					CardHeader(h, { class: 'p-6' }).children(
						CardTitle(h).children('Get oriented'),
						CardDescription(h).children(
							'HumanLayer asks you to put in some time to learn a new way of building. A couple of tips for your first session.',
						),
					),
					CardContent(h, { class: 'pb-4' }).children(
						h.div
							.class('grid gap-4 md:grid-cols-2')
							.children(
								h.div
									.class('rounded-lg bg-accent/10 p-4')
									.children(
										h.h3.class('font-medium mb-2').children('A good first task'),
										h.p
											.class('text-sm text-muted-foreground')
											.children(
												"Choose something real - pick a task you would actually work on. If you already have it very well specified, that's great, but HumanLayer really shines at taking vague requests and turning them into high-quality technical specifications for agents to implement.",
											),
									),
								h.div
									.class('rounded-lg bg-accent/10 p-4')
									.children(
										h.h3.class('font-medium mb-2').children('Alignment and collaboration'),
										h.p
											.class('text-sm text-muted-foreground')
											.children(
												"As you're working, use docs and artifacts to develop a shared mental model with the agent - share a design discussion with a teammate (ideally whoever would be reviewing your PR) to get their comments and feedback, and then send those comments to the agent.",
											),
									),
							),
					),
				),
				// COMMON QUESTIONS: FAQ, moved to the bottom
				Card(h).children(
					CardHeader(h, { class: 'p-6' }).children(
						CardTitle(h).children('Common questions'),
						CardDescription(h).children('The things new users most want to know before they dig in.'),
					),
					CardContent(h, { class: 'space-y-4 pb-4' }).children(
						commonQuestions.map((item) =>
							h.div
								.key(item.question)
								.class('rounded-lg bg-accent/10 p-4')
								.children(
									h.h3.class('font-medium mb-2').children(item.question),
									h.p.class('text-sm text-muted-foreground').children(item.answer),
								),
						),
					),
				),
				h.div.class('flex justify-center gap-3').children(
					Button(h, {
						variant: 'outline',
						element: h.a.attr('href', hrefOf({ to: '/organizations/select' })),
					})
						.on(
							'click',
							({ button, ctrl, meta, shift, alt }) =>
								button === 0 && !ctrl && !meta && !shift && !alt
									? InstallRouteMessage.ClickedSwitchOrganizations()
									: undefined,
							{ preventDefault: true },
						)
						.children(
							Icon(h, 'ArrowRightLeft', ArrowRightLeft, { class: 'h-4 w-4 mr-2' }),
							'Switch Organizations',
						),
					Button(h, { variant: 'outline' })
						.on('click', InstallRouteMessage.ClickedSignOut())
						.children(Icon(h, 'LogOut', LogOut, { class: 'h-4 w-4 mr-2' }), 'Sign Out'),
				),
			),
		)
	},
})

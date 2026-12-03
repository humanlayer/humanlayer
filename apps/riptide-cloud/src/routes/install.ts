import { createFileRoute } from '@tanstack/react-router'

import type { PublicEnvironment } from '@/env'

export const Route = createFileRoute('/install')({})

export interface InstallTarget {
	cask: string
	appName: string
	downloadUrl: string
}

const PRODUCTION_INSTALL_TARGET: InstallTarget = {
	cask: 'humanlayer',
	appName: 'HumanLayer',
	downloadUrl: 'https://update.humanlayer.com/download/darwin-arm64',
}

export const INSTALL_TARGETS: Record<PublicEnvironment, InstallTarget> = {
	prod: PRODUCTION_INSTALL_TARGET,
	beta: {
		cask: 'humanlayer-beta',
		appName: 'HumanLayer-Beta',
		downloadUrl: 'https://update.codelayer.cloud/download/darwin-arm64',
	},
	dev: {
		cask: 'humanlayer-dev',
		appName: 'HumanLayer-Dev',
		downloadUrl: 'https://update.dev.codelayer.gg/download/darwin-arm64',
	},
	local: PRODUCTION_INSTALL_TARGET,
}

// A guide is a link out to a talk, demo, or reading. Video guides carry a
// `videoId` (YouTube id) which upgrades them from a plain link card to a
// clickable thumbnail that plays in a lightbox; non-video guides (reading
// docs) render as link cards. `poster`/`duration` are display-only.
export type Guide = {
	title: string
	description: string
	link: string
	label: string
	videoId?: string
	poster?: string
	duration?: string
	start?: number // seconds to start the embed at
}

// The featured "how to use it" video that anchors the hero, above the fold,
// alongside the install command. Dexter's talking-head product tour.
export const featuredVideo: Guide = {
	title: 'Quick product tour',
	description: 'Watch this first: a compact walkthrough of what it looks like to use HumanLayer day to day.',
	link: 'https://humanlayer.com/prd-626',
	label: 'Watch the tour',
	videoId: 'KQoSiBbsVso',
	poster: '/install-videos/quick-product-tour.jpg',
}

// "Meet the product" guides introduce HumanLayer itself: what it is and what
// it looks like to use it day to day. The quick product tour lives in the hero
// above; these are the longer demos and deep-dives.
export const productGuides: Guide[] = [
	{
		title: 'Shipping a real feature end to end',
		description: 'Follow an end-to-end session from task intake through design collaboration and implementation.',
		link: 'https://youtu.be/kBqRubi7dSk?si=TAsWUdpmTmBska7R&t=1846',
		label: 'Watch the live demo',
		videoId: 'kBqRubi7dSk',
		poster: '/install-videos/shipping-a-real-feature.jpg',
		start: 1846,
	},
	{
		title: 'How we use HumanLayer internally',
		description:
			'How the HumanLayer team uses HumanLayer internally for planning, delegation, review, and follow-up.',
		link: 'https://www.youtube.com/watch?v=eKWCx9nKe4I',
		label: 'Watch the deep dive',
		videoId: 'eKWCx9nKe4I',
		poster: '/install-videos/how-we-use-internally.jpg',
	},
]

// "Operating model & philosophy" guides explain how to work with agents well -
// the mental model, not the product UI. A mix of talks (thumbnails) and reading
// (link cards).
export const philosophyGuides: Guide[] = [
	{
		title: 'Why Software Factories Fail',
		description: 'Why coding agents still need planning, context, review, and human judgment.',
		link: 'https://www.youtube.com/watch?v=Ib5GBkD555M',
		label: 'Watch the talk',
		videoId: 'Ib5GBkD555M',
		poster: '/install-videos/why-software-factories-fail.jpg',
	},
	{
		title: 'An introduction to RPI and QRSPI',
		description:
			'A conference walkthrough of the Research, Plan, Implement (RPI) workflow and its successor QRSPI.',
		link: 'https://hlyr.dev/qrspi-mlops',
		label: 'Watch the 2026 overview',
		videoId: 'YwZR6tc7qYg',
		poster: '/install-videos/qrspi-mlops.jpg',
	},
	{
		title: 'Advanced context engineering for coding agents',
		description: 'Patterns for giving coding agents enough project context to make useful, reviewable changes.',
		link: 'https://github.com/humanlayer/advanced-context-engineering-for-coding-agents/blob/main/ace-fca.md',
		label: 'Read the guide',
	},
	{
		title: 'No Vibes Allowed: Solving Hard Problems in Complex Codebases with Harness Engineering',
		description: 'A deeper look at the workflows and tools behind high-leverage agent sessions.',
		link: 'https://hlyr.dev/nva',
		label: 'Watch the talk',
		videoId: 'rmvDxxNubIg',
		poster: '/install-videos/no-vibes-allowed.jpg',
	},
	{
		title: '12-factor agent principles for coding agent SDKs',
		description: 'Principles for building agent systems that stay debuggable, portable, and production-minded.',
		link: 'https://github.com/ai-that-works/ai-that-works/tree/main/2026-01-13-applying-12-factor-principles-to-coding-agent-sdks',
		label: 'Read the principles',
	},
]

// Answers to the questions new users most often have before they commit to the
// product, surfaced directly on the landing page instead of buried in docs.
export const commonQuestions = [
	{
		question: 'What does HumanLayer keep in its database?',
		answer: 'HumanLayer stores the work you create with it: your tasks, the agent sessions you run, and the artifacts those sessions produce - research, design discussions, plans, and their versions and comments. It also keeps the settings and integrations you configure, like your organization, projects, and Linear or Jira connections, so agents have the context they need. Your code stays in your own environment and repositories; HumanLayer coordinates agents against it rather than storing your codebase.',
	},
	{
		question: 'How should I configure HumanLayer to help me succeed?',
		answer: 'Bring real work, capture context, and review as you go. Connect your issue tracker (Linear or Jira) so tasks arrive with their context, set up your projects so agents know where to work, and invite the teammates who review your PRs. Then lean on the operating model: start from a real task, let agents research and plan, collaborate on the artifacts, and review before you ship.',
	},
]

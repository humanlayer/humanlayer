import type { Html } from '@effect/ui/html'

// A fragment: the caller puts the two nodes among its own children (`.children(ProjectExplanation(h))`).
// Shared with project onboarding so contextual help uses the same vocabulary.
export const ProjectExplanation = <Msg>(h: Html.H<Msg>) => [
	h.p.children(
		'A ',
		h.strong.class('font-semibold text-foreground').children('project'),
		' is a bundle of one or more repositories that you work on often.',
	),
	h.div.children(
		h.p.children(
			'Projects are used as templates for ',
			h.strong.class('font-semibold text-foreground').children('tasks'),
			', which contain:',
		),
		h.ul
			.class('mt-2 list-disc space-y-1 pl-5')
			.children(
				h.li.children(h.strong.class('font-semibold text-foreground').children('coding agent sessions')),
				h.li.children(
					h.strong.class('font-semibold text-foreground').children('artifacts'),
					' like linear/jira/github issues & design documents',
				),
				h.li.children(
					h.strong.class('font-semibold text-foreground').children('diffs and PR data'),
					" for your changes across all the task's repositories",
				),
			),
	),
]

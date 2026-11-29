import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { ProjectList } from '@/minimalist/components/ProjectList.ui'
import { type ComposerSettings, modelCatalog } from '@/minimalist/lib/models'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'
import type { Attachment } from '@/minimalist/lib/use-attachments'

import { BoardPage } from '../BoardPage.ui'
import { Composer } from '../Composer.ui'
import { Prose } from '../Prose.ui'

// Every port here is drawn the way the React story draws its twin: the same data, the same frame.

const BoardPageDemoMessage = UiSchema.TaggedEnum({ RequestedCloseSidebarOnNarrow: {} })

export const BoardPageDemo = Html.component({
	name: 'BoardPageDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: BoardPageDemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedCloseSidebarOnNarrow: ($) => $.model },
	view: (h) =>
		BoardPage(h, {
			props: {},
			onEmit: { RequestedCloseSidebarOnNarrow: () => BoardPageDemoMessage.RequestedCloseSidebarOnNarrow() },
		}),
})

export const ProjectListDemo = Html.component({
	name: 'ProjectListDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => UiProvider(h, { props: {}, view: () => ProjectList(h, { props: {} }) }),
})

export const PROSE_TEXT = `# A research note

Some **bold**, some *emphasis*, ~~struck~~ text and \`inline code\`, with a [page of this app](/settings), an [outside link](https://example.com/docs), a [bare path](src/app.ts) and [a place on the page](#notes).

## Steps

1. Read the failing test
2. Fix the redirect
   - keep the query string
   - drop the hash
3. Open the pull request

- [x] Reproduce it
- [ ] Add a regression test

> A quoted line
> that continues here.

| Name | Count | Note |
| :--- | ---: | :---: |
| alpha | 1 | first |
| beta | 22 | second |

\`\`\`ts
const answer: number = 42
export function greet(name: string) {
  return \`hello \${name}\`
}
\`\`\`

\`\`\`
plain text fence
\`\`\`

---

A line with a footnote[^1].

[^1]: The footnote text.
`

const ProseDemoMessage = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const ProseDemo = Html.component({
	name: 'ProseDemo',
	props: Schema.Struct({ text: Schema.String }),
	model: Schema.Struct({}),
	message: ProseDemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedToast: ($) => $.model },
	view: (h) =>
		Prose(h, {
			props: { text: h.props.text },
			onEmit: { RequestedToast: ({ text }) => ProseDemoMessage.RequestedToast({ text }) },
		}),
})

export const COMPOSER_SETTINGS: ComposerSettings = {
	agent: 'claude',
	model: 'opus',
	effort: 'high',
	fastMode: false,
	permissionsMode: 'default',
}

export const COMPOSER_CATALOG = modelCatalog(null)

export const COMPOSER_VARIANTS = ['empty', 'typed', 'running', 'chip', 'attachments'] as const
export type ComposerVariant = (typeof COMPOSER_VARIANTS)[number]

export const COMPOSER_TEXT: Record<ComposerVariant, string> = {
	empty: '',
	typed: 'Fix the failing test\nand open a pull request',
	running: 'Also add a regression test',
	chip: '',
	attachments: 'Review the attached notes',
}

// One of each state the chips draw.
const ATTACHED: Attachment[] = [
	{ id: 'a1', file: new File(['notes'], 'notes.md'), status: 'ready' },
	{ id: 'a2', file: new File(['log'], 'build.log'), status: 'uploading' },
	{ id: 'a3', file: new File(['x'], 'broken.txt'), status: 'failed' },
]
export const COMPOSER_ATTACHMENTS = ATTACHED

const ComposerDemoMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	ReportedEvent: { tag: Schema.String },
})

const reported = (tag: string) => () => ComposerDemoMessage.ReportedEvent({ tag })

export const ComposerDemo = Html.component({
	name: 'ComposerDemo',
	props: Schema.Struct({ variant: Schema.Literals(COMPOSER_VARIANTS) }),
	model: Schema.Struct({ value: Schema.String, attached: Schema.Array(opaque<Attachment>()) }),
	message: ComposerDemoMessage,
}).make({
	init: ({ props }) => ({ value: COMPOSER_TEXT[props.variant], attached: ATTACHED }),
	update: { UpdatedValue: ($, { value }) => $.evolve({ value }), ReportedEvent: ($) => $.model },
	view: (h, { value, attached }) => {
		const { variant } = h.props
		return Composer(h, {
			props: {
				value,
				placeholder: 'Ask the agent to do anything',
				settings: COMPOSER_SETTINGS,
				catalog: COMPOSER_CATALOG,
				running: variant === 'running',
				canStop: variant === 'running',
				canInterruptAndSend: variant === 'running',
				chip: variant === 'chip' ? { label: 'Denying the command' } : undefined,
				attachments: variant === 'attachments' ? { files: attached } : undefined,
			},
			onEmit: {
				RequestedChange: ({ value: next }) => ComposerDemoMessage.UpdatedValue({ value: next }),
				RequestedSubmit: reported('RequestedSubmit'),
				RequestedStop: reported('RequestedStop'),
				RequestedInterruptAndSend: reported('RequestedInterruptAndSend'),
				RequestedCompact: reported('RequestedCompact'),
				RequestedSettings: reported('RequestedSettings'),
				RequestedHandoff: reported('RequestedHandoff'),
				RequestedClearChip: reported('RequestedClearChip'),
				RequestedAddFiles: reported('RequestedAddFiles'),
				RequestedRetryAttachment: reported('RequestedRetryAttachment'),
				RequestedRemoveAttachment: reported('RequestedRemoveAttachment'),
				RequestedAddIssue: reported('RequestedAddIssue'),
				RequestedMultiplayer: reported('RequestedMultiplayer'),
				RequestedToast: reported('RequestedToast'),
			},
			slots: { above: h.div.class('muted').children('Above the input') },
		})
	},
})

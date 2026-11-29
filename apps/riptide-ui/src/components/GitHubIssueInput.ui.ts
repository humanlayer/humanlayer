import type { Html } from '@effect/ui/html'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'

// `GitHubIssueInput(h, { value, onChange: (value) => Msg, isFetching, disabled, error })`: a view function; the caller owns `value`.
export const GitHubIssueInput = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly value: string
		readonly onChange: (value: string) => Msg | undefined
		readonly isFetching?: boolean | undefined
		readonly disabled?: boolean | undefined
		readonly error?: string | null | undefined
	},
) =>
	Field(h)
		.attr('data-invalid', String(Boolean(input.error)))
		.children(
			FieldLabel(h).attr('for', 'github-issue-input').children('GitHub issue number or URL'),
			h.div.class('relative').children(
				Input(h, { class: 'font-mono pr-8' })
					.attrs({
						id: 'github-issue-input',
						placeholder: '123 or https://github.com/acme/web/issues/123',
						'aria-invalid': String(Boolean(input.error)),
					})
					.value(input.value)
					.disabled(input.disabled ?? false)
					.on('input', ({ value }) => input.onChange(value)),
				input.isFetching === true &&
					SyncGridAnimation(h, {
						variant: 'snake',
						size: 'sm',
						speed: 120,
						class: 'absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground',
					}),
			),
			input.error ? FieldError(h, { errors: [{ message: input.error }] }) : undefined,
		)

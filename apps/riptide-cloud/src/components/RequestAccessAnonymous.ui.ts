import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { Lock } from 'lucide'
import z from 'zod/v4'

import {
	accessRequestCardClass,
	accessRequestDescriptionClass,
	accessRequestFooterClass,
	accessRequestHeadingClass,
	accessRequestMonoStyle,
	accessRequestPrimaryButtonClass,
	accessRequestSecondaryButtonClass,
	accessRequestShellClass,
} from '@/components/RequestAccessLoggedIn'
import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen'

import { ArtifactSummary } from './RequestAccessLoggedIn.ui'

const EMAIL_ID = 'request-access-email'

export const RequestAccessAnonymousProps = Schema.Struct({
	artifactId: Schema.String,
	lookup: opaque<ArtifactInfoInaccessible>(),
	isSubmitting: Schema.optional(Schema.Boolean),
	errorMessage: Schema.optional(Schema.NullOr(Schema.String)),
})

// `onRequestAccess(email)`: the email, trimmed and lowercased, once it parsed.
export const RequestAccessAnonymousEvents = UiSchema.TaggedEnum({ RequestedAccess: { email: Schema.String } })

const RequestAccessAnonymousMessage = UiSchema.TaggedEnum({
	UpdatedEmail: { value: Schema.String },
	SubmittedForm: {},
})

// The access screen for a visitor who is not signed in:
// `RequestAccessAnonymous(h, { props: { artifactId, lookup, isSubmitting?, errorMessage? }, onEmit: { RequestedAccess: ({ email }) => msg } })`.
export const RequestAccessAnonymous = Html.component({
	name: 'RequestAccessAnonymous',
	props: RequestAccessAnonymousProps,
	model: Schema.Struct({ email: Schema.String, validationError: Schema.NullOr(Schema.String) }),
	message: RequestAccessAnonymousMessage,
	events: RequestAccessAnonymousEvents,
	restore: false,
}).make({
	init: () => ({ email: '', validationError: null }),
	update: {
		UpdatedEmail: ($, { value }) => $.evolve({ email: value }),
		SubmittedForm: ($) => {
			const { data: parsedEmail, success } = z.email().safeParse($.model.email.trim())
			if (!success) {
				return $.evolve({ validationError: 'Enter a valid email address.' })
			}
			return $.evolve({ validationError: null }).emit(
				RequestAccessAnonymousEvents.RequestedAccess({ email: parsedEmail.toLowerCase() }),
			)
		},
	},
	view: (h, model) => {
		const { artifactId, lookup, errorMessage } = h.props
		const isSubmitting = h.props.isSubmitting ?? false
		const signInHref = `/auth/signin?returnTo=${encodeURIComponent(`/artifacts/${artifactId}`)}`
		const shownError = model.validationError ?? errorMessage

		return h.div
			.class(accessRequestShellClass)
			.style(accessRequestMonoStyle)
			.children(
				Card(h, { class: accessRequestCardClass }).children(
					Icon(h, 'Lock', Lock, { class: 'mx-auto mb-3 h-12 w-12 text-[#a6adc8]' }),
					h.h2.class(accessRequestHeadingClass).children('Access Required'),
					h.p
						.class(accessRequestDescriptionClass)
						.children('Sign in or request access to this organization to view this artifact.'),

					ArtifactSummary(h, { lookup }),

					h.a
						.attr('href', signInHref)
						.class(`inline-flex items-center justify-center ${accessRequestPrimaryButtonClass}`)
						.children('Sign in'),

					h.div
						.class(
							'my-4 flex items-center gap-2.5 text-[10px] uppercase tracking-[0.1em] text-[#6c7086] before:h-px before:flex-1 before:bg-[#45475a] after:h-px after:flex-1 after:bg-[#45475a]',
						)
						.children('Or'),

					h.form
						.class('text-left')
						.on('submit', RequestAccessAnonymousMessage.SubmittedForm(), { preventDefault: true })
						.children(
							h.label
								.attr('for', EMAIL_ID)
								.class('mb-1.5 block text-[11px] uppercase tracking-[0.05em] text-[#a6adc8]')
								.children('Your email'),
							Input(h, {
								type: 'email',
								class: 'h-auto min-h-0 rounded-none border-[#45475a] bg-[#313244] px-3 py-2 text-[12px] text-[#cdd6f4] placeholder:text-[#6c7086] focus-visible:border-[#cba6f7] focus-visible:ring-0',
							})
								.attrs({
									id: EMAIL_ID,
									placeholder: 'you@company.com',
									'aria-invalid': String(!!model.validationError),
								})
								.value(model.email)
								.on('input', ({ value }) => RequestAccessAnonymousMessage.UpdatedEmail({ value })),
							model.validationError || errorMessage
								? h.p.class('mt-3 text-[12px] text-destructive').children(shownError ?? '')
								: null,
							Button(h, {
								variant: 'secondary',
								class: `mt-3 ${accessRequestSecondaryButtonClass}`,
								type: 'submit',
							})
								.disabled(isSubmitting)
								.children(isSubmitting ? 'Requesting...' : 'Request access'),
						),

					h.p
						.class(accessRequestFooterClass)
						.children('An org admin will be notified and can grant you access.'),
				),
			)
	},
})

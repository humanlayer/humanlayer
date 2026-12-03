import { Config, Context, Duration, Effect, Layer, Predicate, Schedule } from 'effect'
import type * as Schema from 'effect/Schema'

import { EmailKeyGroup } from '../../../lib/integration-key-groups'
import { loadIntegrationKeyGroup } from '../integration-configuration/integration-key-group'
import { cancelScheduledEmail } from './procedures/cancel-scheduled-email'
import { createContact } from './procedures/create-contact'
import { getContact } from './procedures/get-contact'
import { sendEmail } from './procedures/send-email'
import { sendEvent } from './procedures/send-event'
import { updateContact } from './procedures/update-contact'
import { narrowProviderErrors, observeResendErrors } from './resend-error-handling'
import { EmailNotConfiguredError, ResendNotCancelableError } from './resend-errors'
import type { ResendError, ResendProviderError } from './resend-errors'
import { ResendHttpClient } from './resend-http-client.service'

export type ResendSendPlaintextInput = {
	readonly to: string
	readonly subject: string
	readonly text: string
	readonly html?: string
	readonly idempotencyKey: string
}

export type ResendSchedulePlaintextInput = ResendSendPlaintextInput & {
	readonly scheduledAt: Date
}

export type ResendCancelScheduledInput = {
	readonly emailId: string
}

export type ResendGetContactInput = {
	readonly email: string
}

export type ResendUpsertContactInput = {
	readonly email: string
	readonly firstName?: string | null
	readonly lastName?: string | null
	readonly properties?: Readonly<Record<string, string>>
	readonly unsubscribed?: boolean
	readonly segments?: readonly { readonly id: string }[]
}

export type ResendPatchContactPropertiesInput = {
	readonly email: string
	readonly properties: Readonly<Record<string, string>>
	readonly firstName?: string | null
	readonly lastName?: string | null
	readonly unsubscribed?: boolean
}

export type ResendSendEventInput = {
	readonly event: string
	readonly email: string
	readonly payload?: Readonly<Record<string, Schema.Json>>
}

export type ResendContact = {
	readonly id: string
	readonly email: string
	readonly firstName?: string | null
	readonly lastName?: string | null
	readonly unsubscribed?: boolean
	readonly properties: Readonly<Record<string, string>>
}

const resendRetrySchedule = Schedule.exponential(Duration.millis(250)).pipe(
	Schedule.setInputType<ResendProviderError>(),
	Schedule.jittered,
	Schedule.upTo({ times: 3 }),
	Schedule.passthrough,
	Schedule.modifyDelay(({ input, duration }) =>
		Effect.succeed(
			input.retryAfterMs === undefined ? duration : Duration.max(duration, Duration.millis(input.retryAfterMs)),
		),
	),
)

const retryIdempotentResendOperation = <A>(effect: Effect.Effect<A, ResendProviderError>) =>
	Effect.retry(effect, { schedule: resendRetrySchedule, while: (error) => error.retryable })

const retryResendEventRateLimit = <A>(effect: Effect.Effect<A, ResendProviderError>) =>
	Effect.retry(effect, { schedule: resendRetrySchedule, while: Predicate.isTagged('ResendRateLimitError') })

const sendPlaintext = (http: typeof ResendHttpClient.Service, fromEmail: string, input: ResendSendPlaintextInput) =>
	sendEmail({ ...input, fromEmail }).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryIdempotentResendOperation,
		observeResendErrors('send_plaintext', {}),
		narrowProviderErrors('send_plaintext'),
		Effect.withSpan('resend_service.send_plaintext'),
	)

const schedulePlaintext = (
	http: typeof ResendHttpClient.Service,
	fromEmail: string,
	input: ResendSchedulePlaintextInput,
) =>
	sendEmail({ ...input, fromEmail, scheduledAt: input.scheduledAt.toISOString() }).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryIdempotentResendOperation,
		observeResendErrors('schedule_plaintext', {}),
		narrowProviderErrors('schedule_plaintext'),
		Effect.map((result) => ({ ...result, scheduledAt: input.scheduledAt.toISOString() })),
		Effect.withSpan('resend_service.schedule_plaintext'),
	)

const cancelScheduled = (http: typeof ResendHttpClient.Service, input: ResendCancelScheduledInput) =>
	cancelScheduledEmail(input).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryIdempotentResendOperation,
		Effect.catchTag('ResendResourceMissingError', (cause) =>
			Effect.logWarning('Scheduled Resend email was not cancelable').pipe(
				Effect.annotateLogs({ email_id: input.emailId }),
				Effect.andThen(Effect.fail(new ResendNotCancelableError({ emailId: input.emailId, cause }))),
			),
		),
		observeResendErrors('cancel_scheduled', { email_id: input.emailId }),
		narrowProviderErrors('cancel_scheduled'),
		Effect.asVoid,
		Effect.withSpan('resend_service.cancel_scheduled'),
	)

const getResendContact = (http: typeof ResendHttpClient.Service, input: ResendGetContactInput) =>
	getContact(input).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryIdempotentResendOperation,
		Effect.catchTag('ResendResourceMissingError', () => Effect.succeed(null)),
		observeResendErrors('get_contact', {}),
		narrowProviderErrors('get_contact'),
		Effect.withSpan('resend_service.get_contact'),
	)

const upsertResendContact = (http: typeof ResendHttpClient.Service, input: ResendUpsertContactInput) =>
	createContact(input).pipe(
		Effect.provideService(ResendHttpClient, http),
		observeResendErrors('upsert_contact', {}),
		narrowProviderErrors('upsert_contact'),
		Effect.withSpan('resend_service.upsert_contact'),
	)

const patchResendContactProperties = (
	http: typeof ResendHttpClient.Service,
	input: ResendPatchContactPropertiesInput,
) =>
	updateContact(input).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryIdempotentResendOperation,
		observeResendErrors('patch_contact_properties', {}),
		narrowProviderErrors('patch_contact_properties'),
		Effect.withSpan('resend_service.patch_contact_properties'),
	)

const sendResendEvent = (http: typeof ResendHttpClient.Service, input: ResendSendEventInput) =>
	sendEvent(input).pipe(
		Effect.provideService(ResendHttpClient, http),
		retryResendEventRateLimit,
		observeResendErrors('send_event', { event_name: input.event }),
		narrowProviderErrors('send_event'),
		Effect.withSpan('resend_service.send_event'),
	)

export type ResendServiceApi = {
	/**
	 * Whether this deployment can send email (RESEND_API_KEY, RESEND_FROM_EMAIL, and
	 * RESEND_PRODUCT_USERS_SEGMENT_ID all set). When false, the service is a stand-in whose sends
	 * fail with `EmailNotConfiguredError`.
	 */
	readonly configured: boolean
	/** RESEND_FROM_EMAIL when email is set up, otherwise null. Shown to admins in settings. */
	readonly fromAddress: string | null
	readonly sendPlaintext: (
		input: ResendSendPlaintextInput,
	) => Effect.Effect<{ readonly emailId: string }, ResendError>
	readonly schedulePlaintext: (
		input: ResendSchedulePlaintextInput,
	) => Effect.Effect<{ readonly emailId: string; readonly scheduledAt: string }, ResendError>
	readonly cancelScheduled: (input: ResendCancelScheduledInput) => Effect.Effect<void, ResendError>
	readonly getContact: (input: ResendGetContactInput) => Effect.Effect<ResendContact | null, ResendError>
	readonly upsertContact: (
		input: ResendUpsertContactInput,
	) => Effect.Effect<{ readonly contactId: string }, ResendError>
	readonly patchContactProperties: (
		input: ResendPatchContactPropertiesInput,
	) => Effect.Effect<{ readonly contactId: string }, ResendError>
	readonly sendEvent: (input: ResendSendEventInput) => Effect.Effect<void, ResendError>
}

/** The Resend service for a deployment that can send email, over its transport. */
const makeConfiguredResendService = Effect.gen(function* () {
	const fromEmail = yield* Config.String('RESEND_FROM_EMAIL')
	const http = yield* ResendHttpClient
	return {
		configured: true,
		fromAddress: fromEmail,
		sendPlaintext: (input) => sendPlaintext(http, fromEmail, input),
		schedulePlaintext: (input) => schedulePlaintext(http, fromEmail, input),
		cancelScheduled: (input) => cancelScheduled(http, input),
		getContact: (input) => getResendContact(http, input),
		upsertContact: (input) => upsertResendContact(http, input),
		patchContactProperties: (input) => patchResendContactProperties(http, input),
		sendEvent: (input) => sendResendEvent(http, input),
	} satisfies ResendServiceApi
})

/**
 * The Resend service for a deployment that cannot send email. Sends and contact writes fail
 * with `EmailNotConfiguredError`. Cancelling a scheduled email succeeds, since nothing could
 * have been scheduled.
 */
const notConfiguredResendService: ResendServiceApi = {
	configured: false,
	fromAddress: null,
	sendPlaintext: () => failEmailNotConfigured('send_plaintext'),
	schedulePlaintext: () => failEmailNotConfigured('schedule_plaintext'),
	cancelScheduled: () => Effect.void,
	getContact: () => failEmailNotConfigured('get_contact'),
	upsertContact: () => failEmailNotConfigured('upsert_contact'),
	patchContactProperties: () => failEmailNotConfigured('patch_contact_properties'),
	sendEvent: () => failEmailNotConfigured('send_event'),
}

/**
 * Domain email and contact operations backed by Resend. With every email key set it sends through
 * Resend; otherwise it is a stand-in whose sends fail with `EmailNotConfiguredError`.
 */
export class ResendService extends Context.Service<ResendService, ResendServiceApi>()('ResendService', {
	make: Effect.gen(function* () {
		const configured = yield* loadIntegrationKeyGroup(EmailKeyGroup)
		return configured ? yield* makeConfiguredResendService : notConfiguredResendService
	}),
}) {
	static readonly layer = Layer.effect(this, this.make)
}

function failEmailNotConfigured(operation: string) {
	return Effect.fail(new EmailNotConfiguredError({ operation })).pipe(
		Effect.withSpan(`resend_service.${operation}`, { attributes: { email_configured: false } }),
	)
}

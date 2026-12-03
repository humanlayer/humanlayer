import { NodeCrypto } from '@effect/platform-node'
import { BillingKvService, BillingKvServiceLive } from '@humanlayer/billing/billing-kv'
import { makeRedisLive, RedisService } from '@humanlayer/billing/redis'
import type { RedisInitializationError } from '@humanlayer/billing/redis'
import * as EffectSentry from '@sentry/effect/server'
import { Config, Crypto, ManagedRuntime } from 'effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import type { HttpClient } from 'effect/http/HttpClient'
import * as Layer from 'effect/Layer'
import * as Logger from 'effect/Logger'
import * as Tracer from 'effect/Tracer'

import { db, dbReadReplica } from '../db/db'
import { WorkosServiceLive } from '../workos'
import { type AccessRequestService, AccessRequestServiceLive } from './services/access-request/access-request.service'
import type { ArtifactComments } from './services/artifact-comments/artifact-comments'
import { ArtifactCommentsLive } from './services/artifact-comments/artifact-comments-live'
import { BillingCheckoutCompletionService } from './services/billing-checkout-completion/billing-checkout-completion.service'
import { BillingAccessLive } from './services/billing/billing-access-service-live'
import type { BillingAccess } from './services/billing/billing-access.service'
import { type Entitlements, EntitlementsLive } from './services/billing/entitlements.service'
import type { DiffComments } from './services/diff-comments/diff-comments'
import { DiffCommentsLive } from './services/diff-comments/diff-comments-live'
import {
	type DurableStreamsConfig,
	DurableStreamsConfigLive,
} from './services/durable-streams/durable-streams-config.service'
import { type DurableStreamSessionService, DurableStreamSessionServiceLive } from './services/durable-streams/streams'
import {
	type ExperimentAnalyticsService,
	ExperimentAnalyticsServiceLive,
} from './services/experiment-analytics/experiment-analytics.service'
import { GitHubService } from './services/github/github.service'
import { type PersonSpendAnalytics, PersonSpendAnalyticsLive } from './services/metrics/person-spend-analytics.service'
import { OnboardingService } from './services/onboarding/onboarding.service'
import { type PostgresDb, PostgresDbLive } from './services/postgres/postgres-db.service'
import {
	type PostgresReadReplicaDb,
	PostgresReadReplicaDbLive,
} from './services/postgres/postgres-read-replica.service'
import { PrStatusStreamLive } from './services/pr-status-stream/pr-status-stream.layer'
import type { PrStatusStream } from './services/pr-status-stream/pr-status-stream.service'
import { ResendHttpClient } from './services/resend/resend-http-client.service'
import { ResendService } from './services/resend/resend.service'
import { type S3, S3Live } from './services/s3/s3.service'
import {
	type SessionTitleGeneration,
	SessionTitleGenerationLive,
} from './services/session-title-generation/session-title-generation.service'
import { SlackHttpClientLive } from './services/slack/slack-http-client.layer'
import { SlackProviderClient } from './services/slack/slack.client'
import { SlackService } from './services/slack/slack.service'
import { StripeHttpClient } from './services/stripe/stripe-http-client.service'
import { StripeService } from './services/stripe/stripe.service'
import {
	type TaskDiffService,
	TaskDiffServiceLive,
} from './services/task-diff-durable-streams/task-diff-durable-streams.service'
import {
	type TaskIntentClassifier,
	TaskIntentClassifierLive,
} from './services/task-intent-classifier/task-intent-classifier.service'
import { TaskLaunchServiceLive } from './services/task-launch/task-launch.live'
import type { TaskLaunchService } from './services/task-launch/task-launch.service'
import type { WorkosService } from './services/workos/workos.service'
import { WorkspaceSetupServiceLive } from './services/workspace-setup/workspace-setup.live'
import { WorkspaceSetupPersistenceLive } from './services/workspace-setup/workspace-setup.persistence'
import type { WorkspaceSetupService } from './services/workspace-setup/workspace-setup.service'

/**
 * Type of all the services the app runtime will need
 */
export type AppRuntimeServices =
	| HttpClient
	| PostgresDb
	| Crypto.Crypto
	| PostgresReadReplicaDb
	| PersonSpendAnalytics
	| S3
	| WorkosService
	| ResendService
	| AccessRequestService
	| DurableStreamsConfig
	| DurableStreamSessionService
	| TaskDiffService
	| OnboardingService
	| SlackService
	| WorkspaceSetupService
	| GitHubService
	| StripeService
	| StripeHttpClient
	| BillingAccess
	| Entitlements
	| BillingCheckoutCompletionService
	| BillingKvService
	| RedisService
	| ExperimentAnalyticsService
	| DiffComments
	| ArtifactComments
	| TaskLaunchService
	| TaskIntentClassifier
	| PrStatusStream
	| SessionTitleGeneration

/**
 * The type for the actual runtime
 */
export type AppRuntimeInitializationError = Config.ConfigError | RedisInitializationError

export type AppRuntime = ManagedRuntime.ManagedRuntime<AppRuntimeServices, AppRuntimeInitializationError>

export type BillingKvRuntime = ManagedRuntime.ManagedRuntime<
	BillingKvService | RedisService,
	AppRuntimeInitializationError
>

const isLocal = (process.env.SENTRY_ENVIRONMENT ?? 'local') === 'local'

export const EffectTracingLive = isLocal ? Layer.empty : Layer.succeed(Tracer.Tracer, EffectSentry.SentryEffectTracer)

const denseJsonConsoleLogger = Logger.withConsoleLog(Logger.formatJson)

const EffectLoggerLive = Logger.layer(
	isLocal ? [denseJsonConsoleLogger] : [denseJsonConsoleLogger, EffectSentry.SentryEffectLogger],
)

/**
 * Sentry observability for Effect spans, logs, and metrics.
 */
export const SentryEffectLive = Layer.mergeAll(
	EffectTracingLive,
	EffectLoggerLive,
	EffectSentry.SentryEffectMetricsLayer,
)

const RedisLive = makeRedisLive().pipe(Layer.provide(SentryEffectLive))

const BillingKvLive = BillingKvServiceLive.pipe(Layer.provideMerge(RedisLive))

/**
 * The live app runtime layer tree.
 */
const BaseRuntimeLive = Layer.mergeAll(
	NodeCrypto.layer,
	SentryEffectLive,
	PostgresDbLive(db),
	PostgresReadReplicaDbLive(dbReadReplica),
	S3Live,
	BillingKvLive,
	DurableStreamsConfigLive.pipe(Layer.orDie),
)
	// The one fetch transport, provided once. GitHub operations declare HttpClient in R and receive
	// this instance ambiently. Other services still wire their own transport; #2415 removes those.
	.pipe(Layer.provideMerge(FetchHttpClient.layer))

/** Slack's Web API client over its transport. */
const SlackProviderClientWithTransportLive = SlackProviderClient.layer.pipe(Layer.provide(SlackHttpClientLive))

/**
 * Slack over its Web API client. The service and the client both check the SLACK_* keys and read
 * the Slack app's credentials only when all are set.
 */
const SlackServiceWithClientLive = SlackService.layer.pipe(Layer.provide(SlackProviderClientWithTransportLive))

/** Email over its transport. Both check the email keys and read RESEND_* only when all are set. */
const ResendServiceWithTransportLive = ResendService.layer.pipe(Layer.provide(ResendHttpClient.layer))

/**
 * Stripe and its transport, which other services also use. Both follow the Stripe deployment
 * decision: with billing enforcement on, a missing STRIPE_* key stops startup naming it.
 */
const StripeServiceWithTransportLive = StripeService.layer.pipe(Layer.provideMerge(StripeHttpClient.layer))

const CoreServiceLive = Layer.mergeAll(
	WorkosServiceLive,
	ResendServiceWithTransportLive,
	DurableStreamSessionServiceLive,
	TaskDiffServiceLive.pipe(Layer.provide(FetchHttpClient.layer), Layer.orDie),
	// Slack, GitHub, email, and Stripe (billing off) start without their keys: each service checks its
	// key group, logs the missing keys, and runs a stand-in when any is unset.
	SlackServiceWithClientLive.pipe(Layer.orDie),
	WorkspaceSetupServiceLive.pipe(Layer.provide(WorkspaceSetupPersistenceLive)),
	GitHubService.layer.pipe(Layer.orDie),
	StripeServiceWithTransportLive.pipe(Layer.orDie),
	// Reads DURABLE_STREAMS_ORIGIN through DurableStreamsConfig, provided by BaseRuntimeLive below.
	PrStatusStreamLive,
).pipe(Layer.provideMerge(BaseRuntimeLive))

const OnboardingServiceWithDependenciesLive = OnboardingService.layer.pipe(Layer.provide(CoreServiceLive))

const CommentServicesLive = Layer.mergeAll(DiffCommentsLive, ArtifactCommentsLive).pipe(
	Layer.provide(Layer.mergeAll(CoreServiceLive, OnboardingServiceWithDependenciesLive)),
)

export const AppRuntimeLive = Layer.mergeAll(
	AccessRequestServiceLive,
	BillingAccessLive,
	EntitlementsLive,
	PersonSpendAnalyticsLive,
	OnboardingServiceWithDependenciesLive,
	BillingCheckoutCompletionService.layer.pipe(Layer.orDie),
	ExperimentAnalyticsServiceLive.pipe(Layer.orDie),
	TaskLaunchServiceLive,
	TaskIntentClassifierLive,
	SessionTitleGenerationLive,
	CommentServicesLive,
).pipe(Layer.provideMerge(CoreServiceLive))

/**
 * The managed runtime used by Effect oRPC procedures.
 */
export const appRuntime: AppRuntime = ManagedRuntime.make(AppRuntimeLive)

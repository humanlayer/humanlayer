import { WorkOS } from '@workos-inc/node'
import { Config, Context, Effect, Layer, Option, Redacted } from 'effect'

import { EnvironmentVariable } from '@/lib/effect/environment'

/**
 * Define the Workos Config Services used for creating other services that depend on workos stuf
 */
export class WorkosConfig extends Context.Service<
	WorkosConfig,
	{
		workosClientId: string
		workosRedirectUri: string
		workos: WorkOS
		jwksUrl: string
	}
>()('WorkosConfig') {}

/**
 * This is the workos layer which implements the service definition WorkosConfig
 * distinct e.g. from WorkosConfigTest  - this is the correct effect idiom
 */
export const WorkosConfigLive = Layer.effect(
	WorkosConfig,
	Effect.gen(function* () {
		// do effectful things to build it
		const workosClientId = yield* EnvironmentVariable('WORKOS_CLIENT_ID')
		const workosRedirectUri = yield* EnvironmentVariable('WORKOS_REDIRECT_URI')
		const workosApiKey = yield* EnvironmentVariable('WORKOS_API_KEY').pipe(Effect.map(Redacted.make))

		// DEV ONLY. `WORKOS_API_HOSTNAME=host[:port]` points the SDK, and so the JWKS URL below, at a local fake
		// WorkOS over plain HTTP: see apps/devstack/src/fake-workos/README.md. Unset, it is api.workos.com.
		const devApiHost = yield* Config.option(Config.String('WORKOS_API_HOSTNAME'))
		const [apiHostname, port] = Option.getOrElse(devApiHost, () => '').split(':')
		const workos = apiHostname
			? new WorkOS(Redacted.value(workosApiKey), {
					apiHostname,
					port: port ? Number(port) : undefined,
					https: false,
				})
			: new WorkOS(Redacted.value(workosApiKey))

		return {
			workosClientId,
			workosRedirectUri,
			workos,
			jwksUrl: workos.userManagement.getJwksUrl(workosClientId),
		}
	}),
)

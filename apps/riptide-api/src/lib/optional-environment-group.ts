import { logger as defaultLogger } from '../logger'
import {
	classifyIntegrationKeyGroup,
	describeUnconfiguredIntegrationKeyGroup,
	type IntegrationKeyGroup,
	isEnvironmentValueSet,
} from './integration-key-groups'

type MissingKeysLogFields = { readonly integration: string; readonly missingKeys: readonly string[] }

/** The two logger methods this reads; the app logger satisfies it, and tests pass a recorder. */
type OptionalEnvironmentGroupLogger = {
	readonly info: (fields: MissingKeysLogFields, message: string) => void
	readonly warn: (fields: MissingKeysLogFields, message: string) => void
}

/**
 * Reads a group of environment variables for a class-based integration (Jira, Linear, the classic
 * Stripe service). Returns every value when all keys are set, or `null` when any is missing, and
 * logs which keys are missing: `info` when none are set, `warn` when only some are.
 *
 * The Effect services apply the same rule through `loadIntegrationKeyGroup`.
 */
export function optionalEnvironmentGroup<Key extends string>(
	name: string,
	keys: readonly [Key, ...Key[]],
	options: {
		readonly environment?: Readonly<Record<string, string | undefined>>
		readonly logger?: OptionalEnvironmentGroupLogger
	} = {},
): Readonly<Record<Key, string>> | null {
	const environment = options.environment ?? process.env
	const logger = options.logger ?? defaultLogger
	const group: IntegrationKeyGroup<Key> = { name, keys }
	const values = new Map(
		keys.flatMap((key) => {
			const value = environment[key]
			return isEnvironmentValueSet(value) ? [[key, value] as const] : []
		}),
	)
	const status = classifyIntegrationKeyGroup(group, (key) => values.has(key))
	if (!status.configured) {
		const message = describeUnconfiguredIntegrationKeyGroup(group, status)
		const fields = { integration: name, missingKeys: status.missingKeys }
		if (status.partiallySet) logger.warn(fields, message)
		else logger.info(fields, message)
		return null
	}
	// SAFETY: every key in the group is in `values`, since the classification above found none missing.
	return Object.fromEntries(values) as Readonly<Record<Key, string>>
}

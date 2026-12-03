import { Logger } from 'effect'

export type CapturedEffectLog = { readonly level: string; readonly message: string }

/**
 * Records every Effect log line written while the returned layer is provided, so a test can assert
 * what startup said (for example, which keys an integration is missing).
 */
export const makeCapturedEffectLogs = () => {
	const logs: CapturedEffectLog[] = []
	const layer = Logger.layer([
		Logger.make<unknown, void>((options) => {
			// Effect hands a logger the arguments of one log call; a single message is one of them.
			const parts = Array.isArray(options.message) ? options.message : [options.message]
			logs.push({ level: options.logLevel, message: parts.map(String).join(' ') })
		}),
	])
	return { logs, layer }
}

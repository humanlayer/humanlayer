import { layerCodexAuth, layerCodexAuthStore } from '@humanlayer/fold-codex'
import { Config, Effect, Layer, Option } from 'effect'

export const customCodexBackendConfigured = Config.option(Config.String('CODELAYER_CODEX_BASE_URL')).pipe(
	Config.map((url) => Option.isSome(Option.filter(url, (value) => value.trim().length > 0))),
)

/** Where fold keeps the Codex login; defaults to `~/.fold/auth.json` inside fold-codex. */
const codexAuthStorePath = Config.option(Config.String('FOLD_AUTH_PATH')).pipe(
	Config.map((path) => Option.filter(path, (value) => value.trim().length > 0)),
)

export const codexAuthLayer = Layer.unwrap(
	Effect.gen(function* () {
		const authStore = layerCodexAuthStore(
			Option.match(yield* codexAuthStorePath, { onNone: () => ({}), onSome: (path) => ({ path }) }),
		)
		return layerCodexAuth().pipe(Layer.provideMerge(authStore))
	}),
)

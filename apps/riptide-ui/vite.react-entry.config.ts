import { mergeConfig, type UserConfig } from 'vite'

import base from './vite.config'

// A second dev server that serves the React entry (src/main.tsx) instead of the ported one, for comparing the two
// side by side against the same backend. Run it on its own port: see apps/devstack/src/fake-workos/README.md.
export default mergeConfig(base as UserConfig, {
	cacheDir: 'node_modules/.vite-react-entry',
	plugins: [
		{
			name: 'react-entry',
			transformIndexHtml: {
				order: 'pre',
				handler: (html: string) => html.replace('/src/main.ui.ts', '/src/main.tsx'),
			},
		},
	],
})

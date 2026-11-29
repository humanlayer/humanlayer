import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	ArchivedSettingsPageEvents,
	GeneralSettingsPageEvents,
	ProjectsOptInPageEvents,
	ArchivedSettingsPage as ArchivedSettingsPageUi,
	GeneralSettingsPage as GeneralSettingsPageUi,
	GitSettingsPage as GitSettingsPageUi,
	ProjectsOptInPage as ProjectsOptInPageUi,
	ShortcutsSettingsPage as ShortcutsSettingsPageUi,
} from '@/minimalist/components/SettingsPages.ui'
import { useUi } from '@/minimalist/lib/ui-state'

export function GeneralSettingsPage() {
	const { theme, setTheme, showToast } = useUi()
	return (
		<Island
			component={GeneralSettingsPageUi}
			props={{ theme }}
			onEmit={(event) =>
				GeneralSettingsPageEvents.match(event, {
					RequestedTheme: ({ theme: picked }) => setTheme(picked),
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}

/** Each setting shapes what the Commit, Open PR and Merge buttons ask for. Git itself still runs on the host. */
export function GitSettingsPage() {
	return <Island component={GitSettingsPageUi} props={{}} />
}

export function ShortcutsSettingsPage() {
	return <Island component={ShortcutsSettingsPageUi} props={{}} />
}

export function ArchivedSettingsPage() {
	const { showToast } = useUi()
	return (
		<Island
			component={ArchivedSettingsPageUi}
			props={{}}
			onEmit={(event) =>
				ArchivedSettingsPageEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })
			}
		/>
	)
}

/**
 * Projects need the Projects V2 setting. Instead of pointing at Experiments,
 * say what turning it on does and let the user do it here.
 */
export function ProjectsOptInPage() {
	const { showToast } = useUi()
	return (
		<Island
			component={ProjectsOptInPageUi}
			props={{}}
			onEmit={(event) => ProjectsOptInPageEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}

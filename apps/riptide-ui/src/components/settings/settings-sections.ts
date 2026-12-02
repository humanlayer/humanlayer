import { buildConfig } from '@/lib/config'

/**
 * The settings sections. These map 1:1 to the static route files under
 * `routes/settings/` (and to the tabs of the former settings modal).
 */
export type SettingsSection =
	| 'general'
	| 'keybindings'
	| 'agent-sign-in'
	| 'agent'
	| 'tips'
	| 'experiments'
	| 'projects'
	| 'personal-access-tokens'
	| 'billing'
	| 'access-requests'
	| 'users'
	| 'daemons'
	| 'sync'
	| 'diagnostics'
	| 'updates'

export const DEFAULT_SETTINGS_SECTION: SettingsSection = 'general'

/** The route path for a given section, e.g. `/settings/general`. */
export const SETTINGS_SECTION_PATHS = {
	general: '/settings/general',
	keybindings: '/settings/keybindings',
	'agent-sign-in': '/settings/agent-sign-in',
	agent: '/settings/agent',
	tips: '/settings/tips',
	experiments: '/settings/experiments',
	projects: '/settings/projects',
	'personal-access-tokens': '/settings/personal-access-tokens',
	billing: '/settings/billing',
	'access-requests': '/settings/access-requests',
	users: '/settings/users',
	daemons: '/settings/daemons',
	sync: '/settings/sync',
	diagnostics: '/settings/diagnostics',
	updates: '/settings/updates',
} as const satisfies Record<SettingsSection, `/settings/${SettingsSection}`>

export const SETTINGS_SECTION_LABELS = {
	general: 'General',
	keybindings: 'Keybindings',
	'agent-sign-in': 'Sign-in',
	agent: 'Defaults',
	tips: 'Tips',
	experiments: 'Experiments',
	projects: 'Projects',
	'personal-access-tokens': 'Personal access tokens',
	billing: 'Billing',
	'access-requests': 'Access requests',
	users: 'Users',
	daemons: 'Hosts',
	sync: 'Sync',
	diagnostics: 'Diagnostics',
	updates: 'Updates',
} as const satisfies Record<SettingsSection, string>

const SETTINGS_SECTION_TITLES: Partial<Record<SettingsSection, string>> = {
	'agent-sign-in': 'Coding agent sign-in',
	agent: 'Coding agent defaults',
}

export function getSettingsSectionTitle(section: SettingsSection): string {
	return SETTINGS_SECTION_TITLES[section] ?? SETTINGS_SECTION_LABELS[section]
}

/** Type guard for narrowing a raw path segment to a known `SettingsSection`. */
export function isSettingsSection(value: string | undefined): value is SettingsSection {
	return value !== undefined && value in SETTINGS_SECTION_LABELS
}

export function shouldSuppressSettingsSectionTitle(section: string | undefined): boolean {
	return section === 'access-requests'
}

/**
 * Context required to evaluate which conditional sections are visible.
 * Mirrors the gates the modal applied: Billing depends on the build flag or an
 * admin opting into the local preview toggle.
 */
export interface SettingsVisibilityContext {
	/** WorkOS roles for the current user (from the auth bridge's `roles`). */
	roles: string[] | null | undefined
	/** Local admin-only billing preview toggle (`settingsStore.billingPreviewEnabled`). */
	billingPreviewEnabled: boolean
	projectsV2Enabled?: boolean
}

/**
 * Whether the Billing section is visible.
 *
 * Matches the modal's `showBillingTab` rule exactly: visible when billing
 * enforcement is enabled in the build, or when an admin has enabled the local
 * billing preview toggle.
 */
export function isBillingSectionVisible(context: SettingsVisibilityContext): boolean {
	return (
		buildConfig.billingEnforcementEnabled || (!!context.roles?.includes('admin') && context.billingPreviewEnabled)
	)
}

/** Whether a section is visible for the current user/context. */
export function isSettingsSectionVisible(section: SettingsSection, context: SettingsVisibilityContext): boolean {
	switch (section) {
		case 'billing':
			return isBillingSectionVisible(context)
		case 'projects':
			return context.projectsV2Enabled === true
		case 'access-requests':
		case 'users':
			return context.roles?.includes('admin') ?? false
		default:
			return true
	}
}

export interface SettingsSectionGroup {
	/** Optional group header label; ungrouped (top) sections omit this. */
	label?: string
	sections: SettingsSection[]
}

/**
 * Grouped section layout for the settings nav:
 * top (ungrouped): General, Projects, Keybindings, Tips, Experiments
 * Coding agents: Sign-in, Defaults
 * Account: Personal access tokens, Billing
 * System: Hosts, Sync, Diagnostics, Updates
 */
export const SETTINGS_SECTION_GROUPS: SettingsSectionGroup[] = [
	{ sections: ['general', 'projects', 'keybindings', 'tips', 'experiments'] },
	{ label: 'Coding agents', sections: ['agent-sign-in', 'agent'] },
	{ label: 'Account', sections: ['personal-access-tokens', 'billing'] },
	{ label: 'Administration', sections: ['access-requests', 'users'] },
	{ label: 'System', sections: ['daemons', 'sync', 'diagnostics', 'updates'] },
]

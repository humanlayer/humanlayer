/**
 * The one user and one organization the fake WorkOS serves. They are fixed so the database seed, the daemon's
 * self-signed identity and the access tokens all agree without any coordination at runtime.
 */
export const FAKE_WORKOS_DEFAULT_PORT = 9455
export const FAKE_WORKOS_API_KEY = 'sk_test_fake_workos_local_only'
export const FAKE_WORKOS_CLIENT_ID = 'client_fake_workos_local'

export const FAKE_USER = {
	id: 'user_01FAKELOCALDEVUSER0000000',
	email: 'local.dev@humanlayer.localhost',
	firstName: 'Local',
	lastName: 'Developer',
} as const

export const FAKE_ORGANIZATION = {
	/** `organizations.workos_organization_id`, and the `org_id` claim. */
	workosId: 'org_01FAKELOCALDEVORG00000000',
	/** `organizations.id`, and the `internal_org_id` claim (WorkOS calls it the organization's external id). */
	internalId: '0f0e0d0c-0b0a-4a09-8807-060504030201',
	name: 'Local Dev Org',
} as const

export const FAKE_MEMBERSHIP = {
	id: 'om_01FAKELOCALDEVMEMBERSHIP00',
	roleSlug: 'admin',
} as const

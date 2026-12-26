import { createInterface } from 'node:readline/promises'

import { performDeviceAuth, refreshWorkOSToken } from '../auth'
import { saveSession, type WorkOSSession } from '../auth/storage'
import type { EnvironmentConfig, EnvironmentName } from '../lib/macros'
import { createApiORPCClient } from '../orpc/client'

export async function loginCommand(envName: EnvironmentName, envConfig: EnvironmentConfig): Promise<void> {
	try {
		// Step 1: Device auth does not require WorkOS redirect URI setup.
		const session = await performDeviceAuth(envConfig)
		const apiClient = createApiORPCClient(envConfig.apiOrigin, session.access_token)

		// Step 2: List user's organizations
		const { organizations } = await apiClient.auth.user.organizations.list({})
		// The list's activeOrganizationId is internal; membership IDs and refresh use WorkOS IDs.
		const currentOrgId = workosOrgClaim(session.access_token)

		if (organizations.length === 0) {
			throw new Error('No organizations found for this account.')
		}

		// Step 3: Determine target org
		let targetOrgId: string

		if (organizations.length === 1) {
			const org = organizations[0]
			if (!org) throw new Error('Organization list is unexpectedly empty')
			targetOrgId = org.organizationId
			console.log(`  Organization: ${org.organizationName}`)
		} else {
			// Multi-org user — prompt for selection
			console.log('  Select an organization:')
			console.log()
			for (let i = 0; i < organizations.length; i++) {
				const org = organizations[i]
				if (!org) continue
				const marker = org.organizationId === currentOrgId ? ' (current)' : ''
				console.log(`    ${i + 1}. ${org.organizationName}${marker}`)
			}
			console.log()

			const selection = await promptNumber('  Enter number: ', 1, organizations.length)
			const selected = organizations[selection - 1]
			if (!selected) throw new Error('Selected organization is out of range')
			targetOrgId = selected.organizationId
			console.log()
			console.log(`  Selected: ${selected.organizationName}`)
		}

		let scopedSession: WorkOSSession = { ...session, organization_id: targetOrgId }
		if (targetOrgId !== currentOrgId) {
			console.log('  Switching organization...')
			const refreshed = await refreshWorkOSToken(envConfig.apiOrigin, session.refresh_token, targetOrgId)
			if (workosOrgClaim(refreshed.accessToken) !== targetOrgId) {
				throw new Error('The refreshed session does not match the selected organization.')
			}
			scopedSession = {
				...scopedSession,
				access_token: refreshed.accessToken,
				refresh_token: refreshed.refreshToken,
				expires_at: Date.now() + 60 * 60 * 1000,
			}
		}

		await saveSession(envName, scopedSession)
		console.log('  Login successful.')
	} catch (error) {
		console.error(`Login failed: ${error instanceof Error ? error.message : String(error)}`)
		process.exit(1)
	}
}

function workosOrgClaim(accessToken: string): string | undefined {
	// Only used to choose whether to refresh and check the result, not to authenticate the user.
	const payload = accessToken.split('.')[1]
	if (!payload) return undefined
	try {
		const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { org_id?: unknown } | null
		return typeof claims?.org_id === 'string' ? claims.org_id : undefined
	} catch {
		return undefined
	}
}

async function promptNumber(message: string, min: number, max: number): Promise<number> {
	const input = createInterface({ input: process.stdin, output: process.stdout })
	try {
		input.setPrompt(message)
		input.prompt()
		for await (const line of input) {
			const num = Number.parseInt(line, 10)
			if (!Number.isNaN(num) && num >= min && num <= max) return num
			console.log(`  Please enter a number between ${min} and ${max}.`)
			input.prompt()
		}
		throw new Error('Input stream closed')
	} finally {
		input.close()
	}
}

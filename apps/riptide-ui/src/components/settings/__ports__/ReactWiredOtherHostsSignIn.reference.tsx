import { eq, useLiveQuery } from '@tanstack/react-db'

import { useSync } from '@/components/providers/SyncProvider'
import { useLocalHostId } from '@/hooks/use-colocated'
import { useInAppSignInProvider } from '@/hooks/useInAppSignIn'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'

import { SignInHost } from '../agent-sign-in/SignInHost'
import { WiredHostAgentSignInRow } from '../agent-sign-in/WiredHostAgentSignInRow'
import { WiredHostSignInHeader } from '../agent-sign-in/WiredHostSignInHeader'

// The React WiredOtherHostsSignIn, with the signed-in user a story passes in instead of `useAuth()`.
export function ReactWiredOtherHostsSignIn({ userId }: { userId: string }) {
	const claudeProvider = useInAppSignInProvider('claude')
	const codexProvider = useInAppSignInProvider('codex')
	const providers = [claudeProvider, codexProvider].filter((provider) => provider !== null)
	const localHostId = useLocalHostId()
	const { onlineHostsCollection } = useSync()
	// Online hosts sync for the whole org, so keep only the current user's hosts.
	const hosts = useLiveQuery(
		(q) => {
			if (!userId) return undefined
			return q
				.from({ hosts: onlineHostsCollection })
				.where(({ hosts }) => eq(hosts.user_id, userId))
				.select(({ hosts }) => ({
					hostId: hosts.host_id,
					hostName: hosts.host_name,
					status: hosts.status,
					capabilities: hosts.capabilities,
				}))
		},
		[onlineHostsCollection, userId],
	)
	const otherHosts = (hosts.data ?? [])
		// A pi host cannot run a sign-in.
		.filter((host) => host.hostId !== localHostId && !isAttachedSessionsOnly(host))
		.sort((a, b) => Number(b.status === 'online') - Number(a.status === 'online'))

	if (providers.length === 0 || otherHosts.length === 0) return null

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-baseline gap-x-3">
				<h2 className="text-xs uppercase tracking-wider text-foreground">
					{localHostId === null ? 'Hosts' : 'Other hosts'} · {otherHosts.length}
				</h2>
				<p className="text-xs text-muted-foreground">
					HumanLayer shows sign-ins started here. It cannot check these hosts yet.
				</p>
			</div>
			<div className="space-y-4">
				{otherHosts.map((host) => {
					const online = host.status === 'online'
					return (
						<SignInHost key={host.hostId} dimmed={!online}>
							<WiredHostSignInHeader hostId={host.hostId} hostName={host.hostName} online={online} />
							{online
								? providers.map((provider) => (
										<WiredHostAgentSignInRow
											key={provider}
											hostId={host.hostId}
											provider={provider}
										/>
									))
								: null}
						</SignInHost>
					)
				})}
			</div>
		</div>
	)
}

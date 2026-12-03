import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/organizations/create')({})

export function isHumanlayerStaffEmail(email: string | undefined): boolean {
	const domain = email?.split('@')[1]?.toLowerCase()
	return domain === 'humanlayer.dev' || domain === 'humanlayer.com'
}

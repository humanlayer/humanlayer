import { execFile } from 'node:child_process'
import { isAbsolute, basename } from 'node:path'

import { z } from 'zod/v4'

import logger from '@/logger'

const receipt = z.object({
	entrypoint: z.literal('humanlayer'),
	mode: z.literal('shadow'),
	status: z.enum(['accepted', 'deferred', 'invalid_input', 'invalid_response', 'connection_failure', 'timeout']),
	intent_hint: z.enum(['implementation', 'artifact', 'recovery', 'research', 'diagnosis']).nullable(),
	classifier: z.literal('tev1:0.8b-mlx-bf16'),
	effective_model: z.null(),
	elapsed_ms: z.number().int().min(0).max(4000),
})

let busy = false

export function observeLocalManagedRouting(
	task: { project_id: string | null; organization_id: string },
	session: { id: string; prompt: string | null },
) {
	const script = process.env.HUMANLAYER_LOCAL_ROUTING_SCRIPT
	if (
		process.env.BUILD_TYPE !== 'local' ||
		!script ||
		!isAbsolute(script) ||
		basename(script) !== 'route.py' ||
		!task.project_id ||
		task.project_id !== process.env.HUMANLAYER_LOCAL_ROUTING_PROJECT_ID ||
		task.organization_id !== process.env.HUMANLAYER_LOCAL_ROUTING_ORGANIZATION_ID ||
		!session.prompt
	)
		return

	const record = (status: string) =>
		logger.info(
			{ sessionId: session.id, entrypoint: 'humanlayer', mode: 'shadow', effective_model: null, status },
			'Local routing shadow receipt',
		)
	if (busy) {
		record('busy')
		return
	}
	if (Buffer.byteLength(session.prompt) > 8192) {
		record('invalid_input')
		return
	}

	busy = true
	try {
		const child = execFile(
			'/usr/bin/python3',
			['-I', '-B', '-S', script, '--entrypoint', 'humanlayer', '--classify-intent', '--shadow-receipt'],
			{ timeout: 4000, killSignal: 'SIGKILL', maxBuffer: 1024, env: { PATH: '/usr/bin:/bin' } },
			(error, stdout) => {
				busy = false
				if (error) {
					record(error.killed ? 'runner_timeout' : 'runner_failure')
					return
				}
				try {
					const observed = receipt.parse(JSON.parse(stdout))
					if ((observed.status === 'accepted') !== (observed.intent_hint !== null)) {
						record('runner_failure')
						return
					}
					logger.info({ sessionId: session.id, ...observed }, 'Local routing shadow receipt')
				} catch {
					record('runner_failure')
				}
			},
		)
		child.stdin?.on('error', () => {})
		child.stdin?.end(session.prompt)
	} catch {
		busy = false
		record('runner_failure')
	}
}

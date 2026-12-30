import z from 'zod/v4'

import { contractBuilder } from '../../contract-builder'

export const UnshareFolderInputSchema = z.object({
	taskId: z.uuid().describe('The task that the folder is shared with'),
	name: z.string().min(1).describe('What the folder is called there'),
})

export const UnshareFolderOutputSchema = z.object({
	transactionId: z.string(),
})

/** Stops showing the folder in this task. Its files stay in the task they come from. */
export const unshareFolderContract = contractBuilder.input(UnshareFolderInputSchema).output(UnshareFolderOutputSchema)

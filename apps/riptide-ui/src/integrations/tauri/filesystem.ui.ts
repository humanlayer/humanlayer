import type { FilesystemDirectory } from '@humanlayer/riptide-electron-rpc'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { homeDir } from '@tauri-apps/api/path'
import type { DirEntry } from '@tauri-apps/plugin-fs'
import { readDir } from '@tauri-apps/plugin-fs'
import { Data, Effect, Schema } from 'effect'

import { isTauri } from '@/lib/utils'

// `useFilesystemBrowser` as pieces a component embeds. Spread `filesystemBrowserFields` into its Model, start from
// `initialFilesystemBrowser()`, and drive it:
//   RequestedBrowse  -> `startFilesystemBrowse(model)`; when it says `expand`, run a Command whose body is `expandBrowsePath(searchPath)`
//   its result       -> `applyBrowseExpansion(model, expansion)`; when `read` is set, run a Command whose body is `readBrowseDirectories(read)`
//   that result      -> `applyDirectoryRead(model, read)`
export const filesystemBrowserFields = {
	directories: Schema.Array(opaque<FilesystemDirectory>()),
	isLoading: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
	basePath: Schema.String,
	// A directory listing per base path, kept for the life of the browser and mutated in place as the hook's ref was.
	cache: opaque<Map<string, FilesystemDirectory[]>>(),
}

export interface FilesystemBrowserModel {
	readonly directories: ReadonlyArray<FilesystemDirectory>
	readonly isLoading: boolean
	readonly error: string | null
	readonly basePath: string
	readonly cache: Map<string, FilesystemDirectory[]>
}

export const initialFilesystemBrowser = (): FilesystemBrowserModel => ({
	directories: [],
	isLoading: false,
	error: null,
	basePath: '',
	cache: new Map(),
})

export type BrowseExpansion = Data.TaggedEnum<{
	Expanded: { readonly basePath: string }
	Unavailable: {}
}>
export const BrowseExpansion = Data.taggedEnum<BrowseExpansion>()

export type DirectoryRead = Data.TaggedEnum<{
	Read: { readonly basePath: string; readonly directories: FilesystemDirectory[] }
	Failed: { readonly basePath: string }
}>
export const DirectoryRead = Data.taggedEnum<DirectoryRead>()

// No-op in web mode, as the hook was.
export const startFilesystemBrowse = (
	model: FilesystemBrowserModel,
): { readonly model: FilesystemBrowserModel; readonly expand: boolean } =>
	isTauri() ? { model, expand: true } : { model: { ...model, directories: [] }, expand: false }

// Tilde expansion, then the base directory of the typed path.
export const expandBrowsePath = (searchPath: string): Effect.Effect<BrowseExpansion> =>
	Effect.tryPromise(async (): Promise<BrowseExpansion> => {
		let expandedPath = searchPath
		if (expandedPath.startsWith('~')) {
			const home = await homeDir()
			expandedPath = expandedPath.replace(/^~(?=$|\/|\\)/, home)
		}
		const lastSlashIdx = expandedPath.lastIndexOf('/')
		return BrowseExpansion.Expanded({
			basePath: lastSlashIdx === -1 ? '' : expandedPath.substring(0, lastSlashIdx + 1),
		})
	}).pipe(Effect.catch(() => Effect.succeed<BrowseExpansion>(BrowseExpansion.Unavailable())))

export const applyBrowseExpansion = (
	model: FilesystemBrowserModel,
	expansion: BrowseExpansion,
): { readonly model: FilesystemBrowserModel; readonly read: string | null } => {
	if (BrowseExpansion.$is('Unavailable')(expansion)) {
		return { model: { ...model, error: 'Filesystem browsing not available', isLoading: false }, read: null }
	}
	const cached = model.cache.get(expansion.basePath)
	if (cached) {
		return { model: { ...model, basePath: expansion.basePath, directories: cached, isLoading: false }, read: null }
	}
	return { model: { ...model, basePath: expansion.basePath, isLoading: true, error: null }, read: expansion.basePath }
}

export const readBrowseDirectories = (basePath: string): Effect.Effect<DirectoryRead> =>
	Effect.tryPromise(async (): Promise<DirectoryRead> => {
		const entries = await readDir(basePath || '/')
		const directories: FilesystemDirectory[] = entries
			.filter((entry: DirEntry) => entry.isDirectory)
			.map((entry: DirEntry) => ({
				name: entry.name || '',
				path: basePath + (entry.name || ''),
			}))
		return DirectoryRead.Read({ basePath, directories })
	}).pipe(Effect.catch(() => Effect.succeed<DirectoryRead>(DirectoryRead.Failed({ basePath }))))

export const applyDirectoryRead = (model: FilesystemBrowserModel, read: DirectoryRead): FilesystemBrowserModel => {
	if (DirectoryRead.$is('Failed')(read)) {
		// Keep showing last valid directories on read error
		return { ...model, error: `Could not read directory: ${read.basePath}`, isLoading: false }
	}
	model.cache.set(read.basePath, read.directories)
	return { ...model, directories: read.directories, isLoading: false }
}

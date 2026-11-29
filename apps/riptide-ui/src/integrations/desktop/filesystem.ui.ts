import type { FilesystemDirectory } from '@humanlayer/riptide-electron-rpc'
import { Effect } from 'effect'

import * as electronFilesystem from '@/integrations/electron/filesystem'
import * as tauriFilesystem from '@/integrations/tauri/filesystem'
import {
	type BrowseExpansion as BrowseExpansionType,
	type DirectoryRead as DirectoryReadType,
	BrowseExpansion,
	DirectoryRead,
	type FilesystemBrowserModel,
} from '@/integrations/tauri/filesystem.ui'
import { isElectron, isTauri } from '@/lib/utils'

import { getHomeDirectory } from './filesystem'

// `useFilesystemBrowser` of the desktop host (Electron or Tauri) as pieces a component embeds. The Model fields
// (`filesystemBrowserFields`), `initialFilesystemBrowser` and the two result types are the Tauri port's, imported
// from `@/integrations/tauri/filesystem.ui`: the hook's state is the same. Drive it:
//   RequestedBrowse  -> `startFilesystemBrowse(model)`; when it says `expand`, run a Command whose body is `expandBrowsePath(searchPath)`
//   its result       -> `applyBrowseExpansion(model, expansion)`; when `read` is set, run a Command whose body is `readBrowseDirectories(read)`
//   that result      -> `applyDirectoryRead(model, read)`
// The other exports of `filesystem.ts` are plain functions: import them from there.

// No-op in web mode, as the hook was.
export const startFilesystemBrowse = (
	model: FilesystemBrowserModel,
): { readonly model: FilesystemBrowserModel; readonly expand: boolean } =>
	isElectron() || isTauri()
		? { model: { ...model, isLoading: true, error: null }, expand: true }
		: { model: { ...model, directories: [] }, expand: false }

// Tilde expansion, then the base directory of the typed path.
export const expandBrowsePath = (searchPath: string): Effect.Effect<BrowseExpansionType> =>
	Effect.tryPromise(async (): Promise<BrowseExpansionType> => {
		const expandedPath = searchPath.startsWith('~')
			? await getHomeDirectory().then((home) =>
					home === null ? searchPath : searchPath.replace(/^~(?=$|\/|\\)/, home),
				)
			: searchPath
		const lastSlashIndex = expandedPath.lastIndexOf('/')
		return BrowseExpansion.Expanded({
			basePath: lastSlashIndex === -1 ? '' : expandedPath.substring(0, lastSlashIndex + 1),
		})
	}).pipe(Effect.catch(() => Effect.succeed<BrowseExpansionType>(BrowseExpansion.Unavailable())))

export const applyBrowseExpansion = (
	model: FilesystemBrowserModel,
	expansion: BrowseExpansionType,
): { readonly model: FilesystemBrowserModel; readonly read: string | null } => {
	if (BrowseExpansion.$is('Unavailable')(expansion)) {
		return { model: { ...model, isLoading: false }, read: null }
	}
	const cached = model.cache.get(expansion.basePath)
	if (cached) {
		return { model: { ...model, basePath: expansion.basePath, directories: cached, isLoading: false }, read: null }
	}
	return { model: { ...model, basePath: expansion.basePath }, read: expansion.basePath }
}

export const readBrowseDirectories = (basePath: string): Effect.Effect<DirectoryReadType> =>
	Effect.tryPromise(async (): Promise<DirectoryReadType> => {
		const pathToRead = basePath || '/'
		const directories: FilesystemDirectory[] = isElectron()
			? [...(await electronFilesystem.browseDirectories(pathToRead))]
			: await tauriFilesystem.browseDirectories(pathToRead)
		return DirectoryRead.Read({ basePath, directories })
	}).pipe(Effect.catch(() => Effect.succeed<DirectoryReadType>(DirectoryRead.Failed({ basePath }))))

export const applyDirectoryRead = (model: FilesystemBrowserModel, read: DirectoryReadType): FilesystemBrowserModel => {
	if (DirectoryRead.$is('Failed')(read)) {
		return { ...model, error: 'Could not read directory', isLoading: false }
	}
	model.cache.set(read.basePath, read.directories)
	return { ...model, directories: read.directories, isLoading: false }
}

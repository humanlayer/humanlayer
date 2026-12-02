# riptide-cloud's @effect/ui kit

What a `.ui.ts` port in `apps/riptide-cloud` uses in place of each React hook or provider. The shared kit is
`@humanlayer/ui/effect-ui/*` (`bridge`, `store`, `opaque`, `icon`, `react-mount`, `theme-bridge`); this folder is the
app's half, modelled on `apps/riptide-ui/src/effect-ui/`. Each export has a usage comment.

## Bridge keys (`bridge-keys.ts`)

Root-level values, published by the provider that owns them, read with `bridgeStream(Key)` (into the Model, as
`opaque<T>()`) or `readBridge(Key)` (inside a Command):

- `useAuth()` → `AuthBridge`
- `useRiptideApi()` → `ApiBridge` (type `RiptideApi` from `@/api/client`); usually through `readApi` / `apiQueryStream`
- `useQueryClient()` → `QueryClientBridge`; usually through `readQueryClient`
- `useRouter()` → `RouterBridge`; usually through `router.ui.ts`
- `useSync()` → `SyncBridge` (null outside a signed-in frame); usually through `syncLiveQueryStream`
- `useSyncInternal()` → `bridgeStream(SyncInternalBridge)` / `readBridge(SyncInternalBridge)?.confirmTx.tasks(txId)`
- `useHotkeysScopeContext()` → `HotkeyScopesBridge`; usually through `hotkeyStream` / `hotkeyScopeStream`
- `useTheme()` → `ThemeBridge` from `@humanlayer/ui/effect-ui/theme-bridge`
- `useSidebar()` → the `SidebarParts` the `SidebarProvider` owner of `@humanlayer/ui/components/sidebar.ui` hands its view

## Modules

- `router.ui.ts`: `useRouterState({ select })` → `routerStateStream(select)`; `useLocation` → `pathnameStream()`;
  `useSearch` → `searchParamStream(name)`; `useParams` → `pathParamStream(name)`; `useNavigate()` → `navigate(options)`
  in a Command; `<Link>` → `hrefOf(options)` plus a click that runs `navigate`; `useRouter()` → `readRouter()`.
- `query.ui.ts`: `useRiptideApi()` → `readApi()` (direct calls in a Command); `useQuery(api.queryClient.x.queryOptions())`
  → `apiQueryStream((api) => ...)`; plain `useQuery(options)` → `queryStream(options)`; `useMutation` → `mutate(options, vars)`;
  `useQueryClient()` → `readQueryClient()`.
- `live-query.ui.ts`: `useSync()` + `useLiveQuery(q, deps)` → `syncLiveQueryStream((q, sync) => ...)` (Model holds a
  `LiveQueryRead`, initial `noLiveQueryRead()`); `useLiveQuery` over a collection you already hold → `liveQueryStream`;
  `useSync()` for writes → `syncStream()` / `readBridge(SyncBridge)`.
- `hotkeys.ui.ts`: `useHotkeys(keys, cb, options)` → `hotkeyStream(keys, options)` in a Subscription declared only while
  `enabled`; `<HotkeyScopeBoundary scope isActive>` → `hotkeyScopeStream({ scope, rootScopeDisabled, componentName })`
  declared only while `isActive`.
- `hotkey-scopes.ui.ts`: `<HotkeysProvider initiallyActiveScopes={['*', '.']}>` → `HotkeyScopesProvider` (the owner that
  publishes `HotkeyScopesBridge`; for the root port).
- `render.ts`: a `children` slot that must be declared inside a state owner → a `Render` / `RenderMany` prop.
- `SyncProvider`'s value types live in `@/providers/SyncProvider.shared` (import them from there, not from the `.tsx`).

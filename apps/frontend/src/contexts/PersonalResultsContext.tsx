import {
    JSXElement,
    batch,
    createContext,
    createMemo,
    createSignal,
    onCleanup,
    onMount,
    useContext,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { del, get, set } from "idb-keyval";
import {
    ChampionMastery,
    RiotSyncCancelled,
    RiotSyncProgress,
    StoredGames,
    syncRiotGames,
} from "@draftgap/core/src/personal/riot-sync";
import { getPersonalResults } from "@draftgap/core/src/personal/results";
import {
    deleteRiotKey,
    desktopRiotFetch,
    hasRiotKey,
    saveRiotKey,
} from "../api/riot";
import { clearMatchArchive, createMatchArchive } from "../utils/match-archive";
import { useMedia } from "../hooks/useMedia";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";

const STORAGE_KEY = "personal-results";
const SAVE_EVERY_GAMES = 20;
const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

type Saved = {
    riotId: string;
    games: StoredGames;
    mastery?: ChampionMastery;
    updatedAt?: string;
};

type SyncState = {
    progress?: RiotSyncProgress;
    isSyncing: boolean;
    error?: string;
};

function createPersonalResultsContext() {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();
    const { dataset, dataset30Days, isLoaded } = useDataset();

    const [hasKey, setHasKey] = createSignal(false);
    const [saved, setSaved] = createSignal<Saved>();
    const [sync, setSync] = createStore<SyncState>({ isSyncing: false });
    let controller: AbortController | undefined;

    const games = createMemo(() =>
        Object.values(saved()?.games ?? {}).filter((game) => game !== null),
    );
    const results = createMemo(() =>
        isLoaded() && games().length > 0
            ? getPersonalResults(
                  dataset()!,
                  dataset30Days()!,
                  games(),
                  saved()?.mastery,
              )
            : undefined,
    );

    async function store(next: Saved) {
        setSaved(next);
        await set(STORAGE_KEY, next);
    }

    async function refresh() {
        const riotId = config.riotId;
        if (!isDesktop || !hasKey() || !riotId) return;

        controller?.abort();
        const current = new AbortController();
        controller = current;
        setSync(reconcile<SyncState, SyncState>({ isSyncing: true }));

        const previous = saved();
        const known = previous?.riotId === riotId ? previous.games : {};
        let unsaved = 0;
        // Saves run one after another, so an older one never lands last.
        let saving = Promise.resolve();
        const queueSave = (
            games: StoredGames,
            mastery: ChampionMastery | undefined,
            updatedAt?: string,
        ) => {
            saving = saving.then(async () => {
                if (!current.signal.aborted)
                    await store({ riotId, games, mastery, updatedAt });
            });
            return saving;
        };
        try {
            const { games, mastery } = await syncRiotGames({
                fetch: desktopRiotFetch,
                riotId,
                known,
                archive: createMatchArchive(riotId),
                signal: current.signal,
                onProgress: (progress, games, mastery) => {
                    setSync("progress", progress);
                    // Save along the way, so closing the app loses little.
                    if (++unsaved % SAVE_EVERY_GAMES === 0) {
                        queueSave(games, mastery, previous?.updatedAt).catch(
                            console.error,
                        );
                    }
                },
            });
            await queueSave(games, mastery, new Date().toISOString());
        } catch (err) {
            if (err instanceof RiotSyncCancelled || current.signal.aborted)
                return;
            console.error(err);
            setSync("error", err instanceof Error ? err.message : String(err));
        } finally {
            if (controller === current) {
                batch(() => {
                    setSync("isSyncing", false);
                    setSync("progress", undefined);
                });
            }
        }
    }

    /** Saves the account; an empty key keeps the one that is already saved. */
    async function connect(riotId: string, key: string) {
        if (key) {
            await saveRiotKey(key);
            setHasKey(true);
        }
        setConfig("riotId", riotId);
        void refresh();
    }

    /** Removes the key and everything downloaded with it. */
    async function disconnect() {
        controller?.abort();
        controller = undefined;
        await deleteRiotKey();
        await del(STORAGE_KEY);
        await clearMatchArchive();
        batch(() => {
            setHasKey(false);
            setSaved(undefined);
            setConfig("riotId", null);
            setSync(reconcile<SyncState, SyncState>({ isSyncing: false }));
        });
    }

    onMount(() => {
        if (!isDesktop) return;
        const start = async () => {
            const stored = await get<Saved>(STORAGE_KEY);
            if (stored && stored.riotId === config.riotId) setSaved(stored);
            setHasKey(await hasRiotKey());
            await refresh();
        };
        start().catch(console.error);
        const interval = setInterval(() => {
            if (!sync.isSyncing) void refresh();
        }, REFRESH_INTERVAL_MS);
        onCleanup(() => clearInterval(interval));
    });
    onCleanup(() => controller?.abort());

    return {
        hasKey,
        results,
        gameCount: () => games().length,
        updatedAt: () => saved()?.updatedAt,
        sync,
        refresh,
        connect,
        disconnect,
    };
}

const PersonalResultsContext =
    createContext<ReturnType<typeof createPersonalResultsContext>>();

export function PersonalResultsProvider(props: { children: JSXElement }) {
    return (
        <PersonalResultsContext.Provider value={createPersonalResultsContext()}>
            {props.children}
        </PersonalResultsContext.Provider>
    );
}

export function usePersonalResults() {
    const useCtx = useContext(PersonalResultsContext);
    if (!useCtx) throw new Error("No PersonalResultsContext found");

    return useCtx;
}
